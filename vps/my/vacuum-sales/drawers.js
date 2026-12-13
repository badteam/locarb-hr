/* مبيعات الفاكيوم: يحط أقسام الإضافات (الفواتير، تحصيل الفلوس، الطلبات جاية منين) داخل أدراجها في "التفاصيل"
   عشان الصفحة تبقى قصيرة: فوق ملخص ورسوم بس، والتفاصيل تنفتح بضغطة (بدر، 13 ديسمبر).
   Loaded last: the other add-ons insert their boxes into #view, then this moves each one into its drawer. */
(function () {
  var V = document.getElementById('view'); if (!V) return;
  var MAP = { ivbox: 'fold-inv', paybox: 'fold-pay', srcbox: 'fold-src' };
  function tuck() {
    Object.keys(MAP).forEach(function (id) {
      var box = document.getElementById(id), slot = document.getElementById(MAP[id]);
      if (!box || !slot || box.parentNode === slot) return;
      slot.innerHTML = '';
      slot.appendChild(box);
    });
  }
  new MutationObserver(tuck).observe(V, { childList: true });
  tuck();
})();
