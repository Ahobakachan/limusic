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
    function pick(image) {
        const src = image.currentSrc || image.src;
        if (!src || src.length > 180000 || !/^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/.test(src)) {
            alert(ru ? 'Откройте другую или более крупную картинку.' : 'Open another or larger image.');
            return;
        }
        location.href = 'https://limusic-cover.invalid/pick?token=' + token + '&image=' + encodeURIComponent(src);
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
