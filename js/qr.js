const renderRoomQr = (() => {
  let encoder;
  return async function renderRoomQr(container, text) {
    if (!encoder) {
      encoder = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'js/vendor/qrcode.js';
        script.onload = () => resolve(window.qrcode);
        script.onerror = () => { encoder = null; reject(new Error('QR code unavailable.')); };
        document.head.append(script);
      });
    }
    const createQr = await encoder;
    const qr = createQr(0, 'M');
    qr.addData(text);
    qr.make();
    container.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true });
    container.firstElementChild.setAttribute('aria-hidden', 'true');
  };
})();
