//! An isolated Google Images window; it has no Limusic IPC access or shared login.
//! Only a user-selected image reference returns to the metadata editor.
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{net::{IpAddr, SocketAddr}, time::Duration};
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const LIMIT: usize = 20 * 1024 * 1024;
const REFERENCE_LIMIT: usize = 180_000;
const PICK_HOST: &str = "limusic-cover.invalid";

fn valid_token(token: &str) -> bool {
    token.len() == 36 && token.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
}
fn picker_label(token: &str) -> String {
    format!("plus-cover-{token}")
}
fn google_page(url: &Url) -> bool {
    url.scheme() == "https"
        && matches!(url.host_str(), Some("www.google.com" | "consent.google.com"))
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
}

#[derive(Clone, serde::Serialize)]
struct Picked {
    token: String,
    image: String,
}

#[tauri::command]
pub async fn open_google_cover_picker(
    app: AppHandle,
    window: WebviewWindow,
    query: String,
    token: String,
    russian: bool,
) -> Result<(), String> {
    if !valid_token(&token) || query.trim().is_empty() || query.len() > 2000 {
        return Err("Invalid image search".into());
    }
    let mut url = Url::parse("https://www.google.com/search").map_err(|e| e.to_string())?;
    url.query_pairs_mut().append_pair("tbm", "isch").append_pair("q", query.trim())
        .append_pair("hl", if russian { "ru" } else { "en" });
    let label = picker_label(&token);
    let target = window.label().to_owned();
    let script = include_str!("cover_picker.js")
        .replace("__PICK_TOKEN__", &token)
        .replace("__PICK_RUSSIAN__", if russian { "true" } else { "false" });
    let app2 = app.clone();
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        let emit_app = app2.clone();
        let builder = WebviewWindowBuilder::new(&app2, label, WebviewUrl::External(url))
            .title("Limusic Plus — Google Images")
            .inner_size(1150.0, 800.0)
            .incognito(true)
            .initialization_script(script)
            .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny)
            .on_download(|_, _| false)
            .on_navigation(move |url| {
                if url.scheme() == "https" && url.host_str() == Some(PICK_HOST) {
                    if url.as_str().len() <= REFERENCE_LIMIT * 3 && url.path() == "/pick" {
                        let fields: std::collections::HashMap<_, _> = url.query_pairs().collect();
                        if fields.get("token").is_some_and(|v| v.as_ref() == token.as_str()) {
                            if let Some(image) = fields.get("image").filter(|v| v.len() <= REFERENCE_LIMIT) {
                                let _ = emit_app.emit_to(target.as_str(), "plus-google-cover-picked", Picked {
                                    token: token.clone(),
                                    image: image.to_string(),
                                });
                            }
                        }
                    }
                    return false;
                }
                google_page(url)
            });
        let result = crate::http::proxied(builder).build().map(|_| ()).map_err(|e| e.to_string());
        let _ = tx.send(result);
    }).map_err(|e| e.to_string())?;
    rx.await.map_err(|_| "Could not open image picker".to_owned())?
}

#[tauri::command]
pub async fn close_google_cover_picker(app: AppHandle, token: String) -> Result<(), String> {
    if !valid_token(&token) { return Err("Invalid picker token".into()); }
    let app2 = app.clone();
    app.run_on_main_thread(move || {
        if let Some(window) = app2.get_webview_window(&picker_label(&token)) {
            let _ = window.destroy();
        }
    }).map_err(|e| e.to_string())
}

fn public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => {
            let [a,b,c,_] = v.octets();
            !v.is_private() && !v.is_loopback() && !v.is_link_local()
                && !v.is_multicast() && !v.is_unspecified() && !v.is_broadcast()
                && !v.is_documentation()
                && a != 0 && a < 224
                && !(a == 100 && (64..=127).contains(&b))
                && !(a == 192 && b == 0 && (c == 0 || c == 2))
                && !(a == 192 && b == 88 && c == 99)
                && !(a == 198 && (b == 18 || b == 19))
        }
        // Only globally routed unicast; no mapped, NAT64, transition or special-use addresses.
        IpAddr::V6(v) => {
            let s = v.segments();
            s[0] & 0xe000 == 0x2000
                && s[0] != 0x2002
                && !(s[0] == 0x2001 && (s[1] < 0x0200 || s[1] == 0x0db8))
                && s[0] != 0x3fff
        }
    }
}

fn checked_host(url: &Url) -> Result<&str, String> {
    let host = url.host_str().ok_or("Image URL has no hostname")?;
    if url.scheme() != "https" || url.port().is_some() || !url.username().is_empty()
        || url.password().is_some() || host.parse::<IpAddr>().is_ok()
        || !host.contains('.') || host.ends_with('.') || host.starts_with('[') || host.ends_with(".local")
        || host.ends_with(".localhost") || host.ends_with(".internal")
    {
        return Err("Only public HTTPS image URLs are supported".into());
    }
    Ok(host)
}

// A mixed A/AAAA response can include unroutable entries. Never connect to those entries;
// pin only public results, rather than rejecting a usable public answer.
fn public_addresses(addresses: impl IntoIterator<Item = SocketAddr>) -> Vec<SocketAddr> {
    let mut result = Vec::new();
    for mut addr in addresses {
        if let IpAddr::V6(v6) = addr.ip() {
            if let Some(v4) = v6.to_ipv4_mapped() {
                addr = SocketAddr::new(IpAddr::V4(v4), addr.port());
            }
        }
        if public_ip(addr.ip()) && !result.contains(&addr) {
            result.push(addr);
        }
    }
    result
}

fn fake_ip(ip: IpAddr) -> bool {
    // The benchmarking range is commonly used by local VPNs as synthetic DNS answers.
    // These are NOT admissible download destinations, even when a VPN is present.
    match ip {
        IpAddr::V4(v) => { let [a, b, _, _] = v.octets(); a == 198 && (b == 18 || b == 19) }
        IpAddr::V6(v) => v.to_ipv4_mapped().is_some_and(|v| fake_ip(v.into())),
    }
}

#[derive(serde::Deserialize)]
struct DnsResponse {
    #[serde(rename = "Status")]
    status: u32,
    #[serde(rename = "Answer", default)]
    answer: Vec<DnsAnswer>,
}
#[derive(serde::Deserialize)]
struct DnsAnswer {
    #[serde(rename = "type")]
    kind: u16,
    data: String,
}

fn dns_addresses(response: DnsResponse) -> Vec<SocketAddr> {
    if response.status != 0 { return Vec::new(); }
    public_addresses(response.answer.into_iter().filter_map(|record| {
        let ip: IpAddr = record.data.parse().ok()?;
        if !matches!((record.kind, ip), (1, IpAddr::V4(_)) | (28, IpAddr::V6(_))) { return None; }
        Some(SocketAddr::new(ip, 443))
    }))
}

async fn doh_query(client: &reqwest::Client, host: &str, kind: &str) -> Vec<SocketAddr> {
    let Ok(mut response) = client.get("https://dns.google/resolve")
        .query(&[("name", host), ("type", kind)])
        .header(reqwest::header::ACCEPT, "application/dns-json")
        .send().await else { return Vec::new(); };
    if !response.status().is_success() { return Vec::new(); }
    let mut bytes = Vec::new();
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) if bytes.len() + chunk.len() <= 65536 => bytes.extend_from_slice(&chunk),
            Ok(None) => break,
            _ => return Vec::new(),
        }
    }
    serde_json::from_slice::<DnsResponse>(&bytes).map(dns_addresses).unwrap_or_default()
}

async fn public_dns_fallback(host: &str) -> Vec<SocketAddr> {
    // Ask Google Public DNS over HTTPS (domain only, not the image path). Pin the resolver
    // itself so the synthetic local DNS answer cannot redirect this request either.
    let resolvers = [SocketAddr::from(([8, 8, 8, 8], 443)), SocketAddr::from(([8, 8, 4, 4], 443))];
    let Ok(client) = reqwest::Client::builder().no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .resolve_to_addrs("dns.google", &resolvers)
        .timeout(Duration::from_secs(8)).build() else { return Vec::new(); };
    let (a, aaaa) = tokio::join!(doh_query(&client, host, "A"), doh_query(&client, host, "AAAA"));
    public_addresses(a.into_iter().chain(aaaa))
}

async fn resolve_image_host(host: &str) -> Result<Vec<SocketAddr>, String> {
    let addresses: Vec<_> = tokio::time::timeout(Duration::from_secs(8), tokio::net::lookup_host((host, 443)))
        .await.map_err(|_| "Image hostname lookup timed out")?
        .map_err(|_| "Image hostname lookup failed")?.collect();
    let public = public_addresses(addresses.iter().copied());
    if !public.is_empty() { return Ok(public); }
    // Only fall back for an identifiable synthetic VPN DNS response, not localhost/private
    // networks, blocked 0.0.0.0 domains or other DNS errors.
    if addresses.iter().any(|addr| fake_ip(addr.ip())) {
        let public = public_dns_fallback(host).await;
        if !public.is_empty() { return Ok(public); }
        return Err("VPN Fake-IP DNS: could not resolve the image through public DNS. Try its Google thumbnail or paste the image.".into());
    }
    Err("Image host has no public address. Try a different result or paste the image.".into())
}

#[derive(serde::Serialize)]
pub struct DownloadedCover {
    mime: &'static str,
    base64: String,
}

fn raster(bytes: Vec<u8>) -> Result<DownloadedCover, String> {
    let mime = if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        "image/jpeg"
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "image/png"
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        "image/webp"
    } else {
        return Err("Select a JPEG, PNG or WebP image".into());
    };
    Ok(DownloadedCover { mime, base64: STANDARD.encode(bytes) })
}

#[tauri::command]
pub async fn download_google_cover(image: String) -> Result<DownloadedCover, String> {
    if image.len() > REFERENCE_LIMIT { return Err("Image reference too large".into()); }
    if let Some(data) = image.strip_prefix("data:") {
        let (header, bytes) = data.split_once(',').ok_or("Invalid image data")?;
        if !matches!(header, "image/jpeg;base64" | "image/png;base64" | "image/webp;base64") {
            return Err("Unsupported image format".into());
        }
        return raster(STANDARD.decode(bytes).map_err(|_| "Invalid image data")?);
    }
    let mut url = Url::parse(&image).map_err(|_| "Invalid image URL")?;
    // Allow normal image redirects, but resolve and validate every destination independently.
    for _ in 0..4 {
        let host = checked_host(&url)?.to_owned();
        let addresses = resolve_image_host(&host).await?;
        // Pin DNS results, disable proxies and automatic redirects to prevent local-network requests.
        let client = reqwest::Client::builder().no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .resolve_to_addrs(&host, &addresses)
            .timeout(Duration::from_secs(20))
            .build().map_err(|_| "Could not prepare image download")?;
        let mut response = client.get(url.clone())
            .header(reqwest::header::ACCEPT, "image/jpeg,image/png,image/webp")
            .send().await.map_err(|_| "Could not download the selected image")?;
        if response.status().is_redirection() {
            let location = response.headers().get(reqwest::header::LOCATION)
                .and_then(|v| v.to_str().ok()).ok_or("Invalid image redirect")?;
            url = url.join(location).map_err(|_| "Invalid image redirect")?;
            continue;
        }
        if !response.status().is_success() {
            return Err(format!("Image download failed (HTTP {})", response.status()));
        }
        if response.content_length().is_some_and(|n| n > LIMIT as u64) {
            return Err("Image exceeds 20 MB".into());
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| "Image download interrupted")? {
            if bytes.len() + chunk.len() > LIMIT { return Err("Image exceeds 20 MB".into()); }
            bytes.extend_from_slice(&chunk);
        }
        return raster(bytes);
    }
    Err("Too many image redirects".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mixed_dns_pins_only_public_ips() {
        let addresses = ["127.0.0.1:443", "198.18.1.2:443", "8.8.8.8:443", "[::ffff:8.8.8.8]:443", "[::ffff:127.0.0.1]:443"];
        let public = public_addresses(addresses.into_iter().map(|addr| addr.parse().unwrap()));
        assert_eq!(public, vec!["8.8.8.8:443".parse::<SocketAddr>().unwrap()]);
        assert!(fake_ip("198.18.1.2".parse().unwrap()));
        assert!(fake_ip("::ffff:198.19.2.3".parse().unwrap()));
        assert!(!public_ip("198.18.1.2".parse().unwrap()));
        assert!(!fake_ip("192.168.0.1".parse().unwrap()));
        assert!(!fake_ip("0.0.0.0".parse().unwrap()));
    }

    #[test]
    fn doh_only_returns_public_address_records() {
        let data = r#"{"Status":0,"Answer":[{"type":5,"data":"alias.example."},{"type":1,"data":"198.19.0.1"},{"type":1,"data":"8.8.8.8"},{"type":28,"data":"::1"},{"type":28,"data":"2607:f8b0::1"},{"type":1,"data":"2607:f8b0::2"}]}"#;
        let result = dns_addresses(serde_json::from_str(data).unwrap());
        assert_eq!(result, vec!["8.8.8.8:443".parse::<SocketAddr>().unwrap(), "[2607:f8b0::1]:443".parse::<SocketAddr>().unwrap()]);
        let failure = r#"{"Status":3,"Answer":[{"type":1,"data":"8.8.8.8"}]}"#;
        assert!(dns_addresses(serde_json::from_str(failure).unwrap()).is_empty());
    }

    #[test]
    fn rejects_private_and_special_networks() {
        for ip in ["127.0.0.1","169.254.169.254","10.0.0.1","100.64.0.1","192.168.0.1","::1","fc00::1","::ffff:127.0.0.1","2002:7f00:1::","2001:db8::1"] {
            assert!(!public_ip(ip.parse().unwrap()), "{ip}");
        }
        assert!(public_ip("8.8.8.8".parse().unwrap()));
        assert!(public_ip("2607:f8b0::1".parse().unwrap()));
        for url in ["http://example.com/a","https://127.0.0.1/a","https://user@example.com/a","https://example.com:8443/a","https://host.local/a"] {
            assert!(checked_host(&Url::parse(url).unwrap()).is_err(), "{url}");
        }
    }
}
