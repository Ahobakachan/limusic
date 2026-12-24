(() => {
    if (window !== window.top || location.origin !== 'https://www.google.com') return;
    const token = '__PICK_TOKEN__';
    const ru = __PICK_RUSSIAN__;
    const text = ru ? 'Откройте картинку, затем Ctrl + клик по ней или ПКМ → выбрать обложку' : 'Open an image, then Ctrl + click it or right-click → select cover';
    const choose = ru ? 'Выбрать обложку' : 'Select cover';
    const valid = e => {
        const image = e.target instanceof HTMLImageElement ? e.target : null;
        return image && image.naturalWidth >= 100 && image.naturalHeight >= 100 ? image : null;
    };
    // Prefer the pixels already displayed by the isolated browser. This avoids a second
    // privileged network request and works with data URLs, origin-clean thumbnails and CORS.
    function canvasCover(image) {
        try {
            const size = Math.min(720, image.naturalWidth, image.naturalHeight);
            if (size < 100) return null;
            const crop = Math.min(image.naturalWidth, image.naturalHeight);
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            if (!ctx) return null;
            for (const [dimension, quality] of [[size, .9], [size, .8], [Math.min(size, 512), .82], [Math.min(size, 320), .82]]) {
                canvas.width = canvas.height = dimension;
                ctx.fillStyle = '#181818'; ctx.fillRect(0, 0, dimension, dimension);
                ctx.drawImage(image, (image.naturalWidth-crop)/2, (image.naturalHeight-crop)/2,
                    crop, crop, 0, 0, dimension, dimension);
                const data = canvas.toDataURL('image/jpeg', quality);
                if (data.startsWith('data:image/jpeg;base64,') && data.length <= 180000) return data;
            }
        } catch { /* Cross-origin canvas: use the guarded downloader instead. */ }
        return null;
    }
    function browserImage(src) {
        return new Promise(resolve => {
            const image = new Image();
            image.crossOrigin = 'anonymous'; image.referrerPolicy = 'no-referrer';
            let finished = false;
            const done = data => {
                if (finished) return;
                finished = true; clearTimeout(timer);
                image.onload = image.onerror = null;
                resolve(data);
            };
            const timer = setTimeout(() => { done(null); image.removeAttribute('src'); }, 2500);
            image.onload = () => done(canvasCover(image));
            image.onerror = () => done(null);
            image.src = src;
        });
    }
    let picking = false;
    async function pick(image) {
        if (picking) return;
        picking = true;
        try {
            const src = image.currentSrc || image.src;
            const isHttps = /^https:\/\//.test(src);
            const isData = /^data:image\/(jpeg|png|webp);base64,/.test(src);
            if (!src || (!isHttps && !isData)) {
                alert(ru ? 'Откройте другую или более крупную картинку.' : 'Open another or larger image.');
                return;
            }
            const result = canvasCover(image) || (isHttps ? await browserImage(src).catch(() => null) : null) || src;
            if (result.length > 180000) {
                alert(ru ? 'Не удалось подготовить эту картинку. Выберите другую.' : 'Could not prepare this image. Select another one.');
                return;
            }
            location.href = 'https://limusic-cover.invalid/pick?token=' + token + '&image=' + encodeURIComponent(result);
        } finally { picking = false; }
    }
    let menu;
    function hideMenu() { menu?.remove(); menu = undefined; }
    const style = {
        position: 'fixed', zIndex: '2147483647', padding: '10px 14px', color: '#fff',
        background: '#202124', border: '1px solid #5f6368', borderRadius: '8px',
        font: '14px system-ui, sans-serif', boxShadow: '0 3px 14px #0006'
    };
    document.addEventListener('click', e => {
        const image = valid(e);
        if (e.isTrusted && image && (e.ctrlKey || e.altKey)) {
            e.preventDefault(); e.stopImmediatePropagation(); hideMenu(); pick(image);
        } else if (e.target !== menu) hideMenu();
    }, true);
    document.addEventListener('contextmenu', e => {
        const image = valid(e);
        if (!e.isTrusted || !image) return;
        e.preventDefault(); e.stopImmediatePropagation(); hideMenu();
        menu = document.createElement('button');
        menu.textContent = choose + ' (' + image.naturalWidth + '×' + image.naturalHeight + ')';
        Object.assign(menu.style, style, { left: Math.max(0, Math.min(e.clientX, innerWidth-260))+'px',
            top: Math.max(0, Math.min(e.clientY, innerHeight-50))+'px', cursor: 'pointer' });
        menu.addEventListener('click', event => { if (event.isTrusted) { hideMenu(); pick(image); } });
        document.body.appendChild(menu);
    }, true);
    function banner() {
        const bar = document.createElement('div');
        bar.textContent = text;
        Object.assign(bar.style, style, { bottom: '12px', left: '50%', transform: 'translateX(-50%)',
            maxWidth: '90vw', textAlign: 'center', pointerEvents: 'none' });
        document.body.appendChild(bar);
    }
    if (document.body) banner(); else document.addEventListener('DOMContentLoaded', banner, { once: true });
})();
