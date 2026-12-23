//! Download explicitly authorized audio from a public HTTPS URL, without cookies, proxies,
//! redirect trust, or access to local addresses. Only the temporary copy is retagged.
use std::{net::{IpAddr, SocketAddr}, path::Path, time::Duration};
use lofty::{file::{AudioFile, TaggedFileExt}, tag::{Accessor, Tag}, config::WriteOptions, probe::Probe};
use reqwest::{Url, redirect::Policy};
use serde::Deserialize;

const MAX_BYTES: usize = 300 * 1024 * 1024;

#[derive(Deserialize)]
pub struct RepairTags {
    pub title: String,
    pub artist: String,
    pub album: String,
    pub year: String,
}

fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let [a,b,c,_] = v.octets();
            !(a == 0 || a == 10 || a == 127 || a >= 224 ||
                (a == 100 && (64..=127).contains(&b)) || (a == 169 && b == 254) ||
                (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168) ||
                (a == 192 && b == 0 && (c == 0 || c == 2)) ||
                (a == 192 && b == 88 && c == 99) ||
                (a == 198 && (b == 18 || b == 19 || (b == 51 && c == 100))) ||
                (a == 203 && b == 0 && c == 113))
        }
        IpAddr::V6(v) => {
            let seg = v.segments();
            // Only global unicast; reject special-purpose, documentation and transition ranges.
            seg[0] & 0xe000 == 0x2000 && seg[0] != 0x2002 &&
                !(seg[0] == 0x2001 && (seg[1] < 0x0200 || seg[1] == 0x0db8)) &&
                seg[0] != 0x3fff
        }
    }
}

fn host(url: &Url) -> Result<&str, String> {
    if url.scheme() != "https" || url.port_or_known_default() != Some(443) ||
        !url.username().is_empty() || url.password().is_some() {
        return Err("Use a public HTTPS audio-file URL.".into());
    }
    let h = url.host_str().ok_or("Missing host.")?;
    if !h.contains('.') || h.ends_with('.') || h.parse::<IpAddr>().is_ok() || h.starts_with('[') { return Err("Use a public DNS name.".into()); }
    Ok(h)
}

fn extension(url: &Url) -> Option<String> {
    let ext = url.path().rsplit_once('.')?.1.to_ascii_lowercase();
    matches!(ext.as_str(), "mp3" | "flac" | "m4a" | "ogg").then_some(ext)
}

fn retag(path: &Path, tags: RepairTags) -> Result<u64, String> {
    let mut audio = Probe::open(path).map_err(|e| e.to_string())?
        .guess_file_type().map_err(|e| e.to_string())?
        .read().map_err(|e| e.to_string())?;
    let duration = audio.properties().duration().as_secs();
    if duration == 0 { return Err("Not a playable audio recording.".into()); }
    let kind = audio.primary_tag_type();
    if audio.primary_tag().is_none() { audio.insert_tag(Tag::new(kind)); }
    let tag = audio.primary_tag_mut().ok_or("Audio tags unavailable.")?;
    tag.set_title(tags.title);
    tag.set_artist(tags.artist);
    if !tags.album.is_empty() { tag.set_album(tags.album); }
    if let Ok(year) = tags.year.parse::<u32>() { tag.set_year(year); }
    audio.save_to_path(path, WriteOptions::default()).map_err(|e| e.to_string())?;
    Ok(duration)
}

pub async fn download(raw: String, tags: RepairTags) -> Result<(String, Vec<u8>, u64), String> {
    if raw.len() > 4096 || tags.title.trim().is_empty() || tags.artist.trim().is_empty() ||
        [&tags.title, &tags.artist, &tags.album, &tags.year].iter().any(|s| s.len() > 2000 || s.chars().any(char::is_control)) ||
        (!tags.year.is_empty() && (tags.year.len() != 4 || !tags.year.bytes().all(|b| b.is_ascii_digit()))) {
        return Err("Invalid audio metadata or URL.".into());
    }
    let mut url = Url::parse(&raw).map_err(|_| "Invalid audio URL.")?;
    let original_ext = extension(&url).ok_or("Link must point directly to MP3, FLAC, M4A or OGG.")?;
    for _ in 0..5 {
        let domain = host(&url)?.to_owned();
        let addrs: Vec<SocketAddr> = tokio::time::timeout(Duration::from_secs(10), tokio::net::lookup_host((domain.as_str(), 443)))
            .await.map_err(|_| "DNS lookup timed out.")?.map_err(|_| "DNS lookup failed.")?.collect();
        if addrs.is_empty() || addrs.iter().any(|a| !public_ip(a.ip())) { return Err("Address is not public.".into()); }
        let client = reqwest::Client::builder().no_proxy().redirect(Policy::none())
            .resolve_to_addrs(&domain, &addrs).connect_timeout(Duration::from_secs(15))
            .timeout(Duration::from_secs(180)).build().map_err(|_| "Download client could not start.")?;
        let mut response = client.get(url.clone()).send().await.map_err(|e| e.without_url().to_string())?;
        if response.status().is_redirection() {
            let target = response.headers().get(reqwest::header::LOCATION).and_then(|v| v.to_str().ok()).ok_or("Invalid redirect.")?;
            url = url.join(target).map_err(|_| "Invalid redirect.")?;
            continue;
        }
        response = response.error_for_status().map_err(|e| e.without_url().to_string())?;
        if response.content_length().is_some_and(|n| n > MAX_BYTES as u64) { return Err("Audio exceeds 300 MB.".into()); }
        let content_type = response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("");
        if !(content_type.starts_with("audio/") || content_type.starts_with("application/octet-stream") ||
            content_type.starts_with("application/ogg") || content_type.starts_with("video/mp4")) {
            return Err("The URL did not return an audio file.".into());
        }
        let ext = extension(&url).unwrap_or(original_ext);
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|e| e.without_url().to_string())? {
            if bytes.len().saturating_add(chunk.len()) > MAX_BYTES { return Err("Audio exceeds 300 MB.".into()); }
            bytes.extend_from_slice(&chunk);
        }
        return tokio::task::spawn_blocking(move || {
            let dir = tempfile::tempdir().map_err(|e| e.to_string())?;
            let name = format!("recording.{ext}");
            let path = dir.path().join(&name);
            std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
            let duration = retag(&path, tags)?;
            if std::fs::metadata(&path).map_err(|e| e.to_string())?.len() > MAX_BYTES as u64 { return Err("Tagged audio exceeds 300 MB.".into()); }
            let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
            Ok((name, bytes, duration))
        }).await.map_err(|e| e.to_string())?;
    }
    Err("Too many redirects.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_public_addresses() {
        for addr in ["127.0.0.1", "10.1.1.1", "169.254.169.254", "192.168.3.4", "100.64.0.1", "::ffff:127.0.0.1", "::1", "fc00::1", "2001:db8::1", "2002:7f00:1::1"] {
            assert!(!public_ip(addr.parse().unwrap()), "{addr}");
        }
        assert!(public_ip("8.8.8.8".parse().unwrap()));
        assert!(public_ip("2606:4700::1111".parse().unwrap()));
    }
}
