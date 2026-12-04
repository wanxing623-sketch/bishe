/* 全局渐进增强：只处理「不加载 JS 也能用」之外的小体验。 */
(function () {
  'use strict';

  // 1) 表单提交防重复：提交后按钮变"处理中"，避免重复下单/入库
  document.querySelectorAll('form').forEach(function (form) {
    form.addEventListener('submit', function () {
      var btn = form.querySelector('button[type="submit"]');
      if (!btn || btn.dataset.busy) return;
      btn.dataset.busy = '1';
      var label = btn.textContent;
      btn.textContent = '处理中…';
      btn.setAttribute('aria-busy', 'true');
      // 若浏览器阻止了提交（如 HTML5 校验失败），恢复按钮
      setTimeout(function () {
        if (!form.checkValidity || form.checkValidity() === false) return;
      }, 40);
      window.setTimeout(function () {
        if (document.visibilityState === 'visible') {
          btn.textContent = label;
          btn.removeAttribute('aria-busy');
          delete btn.dataset.busy;
        }
      }, 6000);
    });
  });

  // 2) 数字输入：滚轮不误改数值
  document.querySelectorAll('input[type="number"]').forEach(function (el) {
    el.addEventListener('wheel', function (e) {
      if (document.activeElement === el) e.preventDefault();
    }, { passive: false });
  });

  // 3) 档案页：体重/身高变化时给出即时预估，减少"保存后才知道结果"的挫败感
  var form = document.getElementById('profile-form');
  if (form) {
    var out = document.querySelector('[data-live-target]');
    var fields = ['age', 'gender', 'height_cm', 'weight_kg'];
    function num(id) {
      var el = document.getElementById(id);
      return el ? parseFloat(el.value) : NaN;
    }
    function recalc() {
      var age = num('age'), h = num('height_cm'), w = num('weight_kg');
      var genderEl = document.getElementById('gender');
      var gender = genderEl ? genderEl.value : 'male';
      if (!out || !age || !h || !w) return;
      var bmr = 10 * w + 6.25 * h - 5 * age + (gender === 'male' ? 5 : -161);
      var actEl = form.querySelector('input[name="activity_level"]:checked');
      var factors = { sedentary: 1.2, light: 1.375, moderate: 1.55, high: 1.725 };
      var f = factors[actEl ? actEl.value : 'light'] || 1.375;
      var bmi = w / Math.pow(h / 100, 2);
      out.textContent = 'BMR ' + Math.round(bmr) + ' kcal · TDEE ' + Math.round(bmr * f) +
        ' kcal · BMI ' + bmi.toFixed(1);
    }
    fields.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('input', recalc);
    });
    if (document.getElementById('gender')) {
      document.getElementById('gender').addEventListener('change', recalc);
    }
    form.querySelectorAll('input[name="activity_level"], input[name="goal"]').forEach(function (el) {
      el.addEventListener('change', recalc);
    });
    recalc();
  }
})();
