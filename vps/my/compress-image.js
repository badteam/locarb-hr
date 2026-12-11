/* LoCarb shared photo compressor - window.compressImage(file, kind)
   kind 'photo' -> max 1600px, JPEG 0.78 | kind 'doc' -> max 2200px, JPEG 0.85 (invoices, labels, IDs the AI reads)
   Never blocks an upload: PDFs, videos, small files (< 300KB), GIF/SVG, or any failure return the original file.
   Same logic as locarb-hr src/lib/compressImage.js. */
(function () {
  if (window.compressImage) return;
  var PRESETS = { photo: { max: 1600, q: 0.78 }, doc: { max: 2200, q: 0.85 } };
  var SKIP = 300 * 1024;

  function viaImage(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () { setTimeout(function () { URL.revokeObjectURL(url); }, 1000); res(img); };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('decode')); };
      img.src = url;
    });
  }
  async function decode(file) {
    if (typeof createImageBitmap === 'function') {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* next */ }
      try { return await createImageBitmap(file); } catch (e) { /* next */ }
    }
    return viaImage(file);
  }

  window.compressImage = async function (file, kind) {
    try {
      if (!file || !file.type || file.type.indexOf('image/') !== 0) return file;
      if (/gif|svg/i.test(file.type)) return file;
      if (file.size < SKIP) return file;
      var p = PRESETS[kind] || PRESETS.photo;
      var src = await decode(file);
      var w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
      if (!w || !h) return file;
      var s = Math.min(1, p.max / Math.max(w, h));
      var c = document.createElement('canvas');
      c.width = Math.round(w * s); c.height = Math.round(h * s);
      var x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
      x.drawImage(src, 0, 0, c.width, c.height);
      if (src.close) src.close();
      var blob = await new Promise(function (r) { c.toBlob(r, 'image/jpeg', p.q); });
      if (!blob || blob.size >= file.size) return file;
      var base = String(file.name || 'photo').replace(/\.[^.]+$/, '') || 'photo';
      return new File([blob], base + '.jpg', { type: 'image/jpeg', lastModified: Date.now() });
    } catch (e) { return file; }
  };
})();
