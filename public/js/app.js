/* หมอด่วน — สคริปต์หน้าเว็บ (เขียนเอง ไม่มี dependency · ไม่ใช้ innerHTML/eval/document.write · ไม่ตั้ง style attribute: ใช้คลาส + CSSOM)
   1) เลื่อนเข้าตามสกรอลล์ (IntersectionObserver)  2) ลูปเฟรมตามการเลื่อน: เงา header, พารัลแลกซ์เบา (data-parallax), เส้นขั้นตอนที่ "วาด"
   3) หยุดแอนิเมชันเมื่อแท็บไม่ active/ภาพพ้นจอ  4) เมนูมือถือ (Enter/Space/Esc + aria-expanded)  5) carousel รีวิว
   ทุกอย่างเป็น "ส่วนเสริม": ปิด JS แล้วเนื้อหา/เมนู/carousel/ขั้นตอนยังใช้ได้ (ดู site.css) */
(function () {
  'use strict'
  var root = document.documentElement
  root.classList.add('js-ready')

  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)')
  var small = window.matchMedia('(max-width: 48rem)')
  function qsa(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)) }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)) }
  function listen(mq, fn) { if (mq.addEventListener) mq.addEventListener('change', fn) }

  // ---- 1) เลื่อนเข้า ----
  var items = qsa('.reveal')
  function cleanup(el) {
    // เมื่อเล่นจบ ถอดคลาสออก: ไม่ให้ transition-delay (.d1…) ค้างไปหน่วง hover ของการ์ด
    el.classList.remove('reveal', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'in')
  }
  function show(el) {
    if (el.classList.contains('in')) return
    el.classList.add('in')
    var done = function (e) {
      if (e && (e.target !== el || e.propertyName !== 'opacity')) return
      el.removeEventListener('transitionend', done)
      cleanup(el)
    }
    el.addEventListener('transitionend', done)
    setTimeout(function () { done() }, 3500)
  }
  if (reduce.matches || !('IntersectionObserver' in window)) {
    items.forEach(cleanup)
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        // อยู่เหนือจอ (เช่น กระโดดไปยังจุดยึดด้านล่าง) ก็เปิดทันที ไม่ปล่อยให้ซ่อน
        if (e.isIntersecting || e.boundingClientRect.top < 0) { show(e.target); io.unobserve(e.target) }
      })
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.1 })
    items.forEach(function (el) { io.observe(el) })
  }

  // ---- 3) หยุดเมื่อแท็บไม่ active / ภาพ hero พ้นจอ ----
  var art = document.querySelector('.hero-art')
  var artVisible = true
  function syncPause() {
    if (art) art.classList.toggle('is-paused', document.hidden || !artVisible)
  }
  document.addEventListener('visibilitychange', syncPause)
  if (art && 'IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      artVisible = entries[entries.length - 1].isIntersecting
      syncPause()
    }).observe(art)
  }

  // ---- 2) ลูปเฟรมตามการเลื่อน (อ่านตำแหน่งก่อนแล้วค่อยเขียน) ----
  var header = document.querySelector('.site-header')
  var layers = qsa('[data-parallax]')
  var SPEED = { slow: 0.04, fast: 0.1 }
  var MAX = 36
  var stepLists = qsa('[data-steps]')
  var ticking = false

  // พารัลแลกซ์: ปิดบนจอ ≤ 48rem และเมื่อ reduced-motion; อิงตำแหน่งของ "ส่วน" ที่ภาพตกแต่งอยู่ (ไม่ใช้ตัวภาพเอง เพราะมันขยับตามค่าที่เราตั้ง)
  function parallax() {
    var on = !reduce.matches && !small.matches && !document.hidden
    var vh = window.innerHeight
    layers.forEach(function (el) {
      var v = 0
      if (on) {
        var r = (el.closest('section') || document.body).getBoundingClientRect()
        if (r.bottom < -200 || r.top > vh + 200) return
        v = clamp((r.top + r.height / 2 - vh / 2) * (SPEED[el.getAttribute('data-parallax')] || 0), -MAX, MAX)
      }
      el.style.setProperty('--py', v.toFixed(1) + 'px') // CSSOM (ไม่ถูก CSP style-src บล็อก)
    })
  }

  // เส้นเชื่อมขั้นตอน: p = สัดส่วนที่เลื่อนผ่าน (0–1) แบ่งเป็นช่วงต่อเส้น; ตั้ง --draw ที่ <li> และคลาส is-on เมื่อเส้นมาถึงขั้นนั้น
  function steps() {
    var vh = window.innerHeight
    stepLists.forEach(function (wrap) {
      if (!wrap.classList.contains('steps-live')) return
      var lis = qsa('.step', wrap)
      var n = lis.length
      var r = wrap.getBoundingClientRect()
      var p = clamp((vh * 0.8 - r.top) / (r.height + vh * 0.25), 0, 1)
      lis.forEach(function (li, i) {
        li.style.setProperty('--draw', clamp(p * n - i, 0, 1).toFixed(3))
        li.classList.toggle('is-on', i === 0 ? p > 0 : p * n >= i)
      })
    })
  }
  function setStepsLive() {
    stepLists.forEach(function (wrap) {
      wrap.classList.toggle('steps-live', !reduce.matches)
      if (reduce.matches) qsa('.step', wrap).forEach(function (li) { li.style.removeProperty('--draw'); li.classList.remove('is-on') })
    })
    steps()
  }

  function frame() {
    ticking = false
    if (header) header.classList.toggle('is-stuck', (window.pageYOffset || 0) > 0 && header.getBoundingClientRect().top <= 0)
    parallax()
    steps()
  }
  function onScroll() { if (!ticking) { ticking = true; window.requestAnimationFrame(frame) } }
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('resize', onScroll)
  document.addEventListener('visibilitychange', onScroll)
  listen(reduce, function () { setStepsLive(); onScroll() })
  listen(small, onScroll)
  setStepsLive()
  frame()

  // ---- 4) เมนูมือถือ ----
  var toggle = document.getElementById('nav-toggle')
  if (toggle) {
    // ปุ่มเป็น checkbox (ทำงานได้เองโดยไม่ต้องมี JS — Space เปิด/ปิดตามธรรมชาติ); เมื่อมี JS: ประกาศเป็นปุ่มที่ขยาย/ยุบได้ + Enter ก็เปิดได้
    // aria-expanded ตั้งผ่าน JS เท่านั้น (ถ้าใส่ใน HTML แล้วปิด JS ค่าจะค้างเป็น false ทั้งที่เมนูเปิดอยู่)
    toggle.setAttribute('role', 'button')
    var sync = function () { toggle.setAttribute('aria-expanded', toggle.checked ? 'true' : 'false') }
    var setOpen = function (open) { toggle.checked = open; sync() }
    sync()
    toggle.addEventListener('change', sync)
    toggle.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); setOpen(!toggle.checked) }
    })
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && toggle.checked) { setOpen(false); toggle.focus() }
    })
    var list = document.getElementById('nav-list')
    if (list) list.addEventListener('click', function (e) {
      if (e.target && e.target.closest && e.target.closest('a')) setOpen(false)
    })
  }

  // ---- 5) carousel รีวิว: เส้นทางหลักคือ CSS scroll-snap (ใช้ได้ไม่มี JS) — JS เพิ่มปุ่มก่อนหน้า/ถัดไป จุดบอกตำแหน่ง และเลื่อนอัตโนมัติช้า ๆ ----
  // เลื่อนอัตโนมัติเฉพาะเมื่อ: ไม่ reduced-motion, อยู่ในจอ, แท็บเห็นอยู่, ไม่มีเมาส์อยู่บน/โฟกัสอยู่ใน/แตะอยู่ และผู้ใช้ไม่ได้กดหยุด (WCAG 2.2.2: มีปุ่มหยุด)
  qsa('[data-carousel]').forEach(function (car) {
    var track = car.querySelector('.carousel-track')
    var slides = track ? track.children : []
    if (!track || slides.length < 2) return
    var prev = car.querySelector('[data-car-prev]')
    var next = car.querySelector('[data-car-next]')
    var dotsBox = car.querySelector('[data-car-dots]')
    var pauseBtn = car.querySelector('[data-car-toggle]')
    var pages = 0, step = 1, maxScroll = 0, idx = 0
    var held = false, userPaused = false, inView = false, timer = null, raf = 0

    function measure() {
      step = slides[1].offsetLeft - slides[0].offsetLeft || track.clientWidth
      maxScroll = Math.max(0, track.scrollWidth - track.clientWidth)
      var n = Math.max(1, Math.round(maxScroll / step) + 1)
      if (n !== pages) {
        pages = n
        while (dotsBox.firstChild) dotsBox.removeChild(dotsBox.firstChild)
        for (var i = 0; i < pages; i++) {
          var b = document.createElement('button')
          b.type = 'button'
          b.className = 'car-dot'
          b.setAttribute('aria-label', car.getAttribute('data-dot-label') + ' ' + (i + 1))
          b.addEventListener('click', goTo.bind(null, i))
          dotsBox.appendChild(b)
        }
      }
      ;[prev, next, dotsBox].forEach(function (el) { if (el) el.hidden = pages < 2 })
      label()
      mark()
    }
    function pos(i) { return Math.min(i * step, maxScroll) }
    function mark() {
      idx = track.scrollLeft >= maxScroll - 2 ? pages - 1 : clamp(Math.round(track.scrollLeft / step), 0, pages - 1)
      for (var i = 0; i < dotsBox.children.length; i++) {
        if (i === idx) dotsBox.children[i].setAttribute('aria-current', 'true')
        else dotsBox.children[i].removeAttribute('aria-current')
      }
    }
    function goTo(i) {
      idx = (i + pages) % pages // ถึงปลายทางแล้วกดถัดไป = วนกลับต้น
      track.scrollTo({ left: pos(idx), behavior: reduce.matches ? 'auto' : 'smooth' })
      mark()
      run()
    }
    function shouldRun() { return !userPaused && !held && inView && !document.hidden && !reduce.matches && pages > 1 }
    function run() {
      window.clearInterval(timer)
      timer = shouldRun() ? window.setInterval(function () { goTo(idx + 1) }, 6500) : null
    }
    function label() {
      if (!pauseBtn) return
      pauseBtn.textContent = car.getAttribute(userPaused ? 'data-play-label' : 'data-pause-label')
      pauseBtn.hidden = reduce.matches || pages < 2 // reduced-motion: ไม่มีการเลื่อนอัตโนมัติให้หยุด
    }

    if (prev) prev.addEventListener('click', function () { goTo(idx - 1) })
    if (next) next.addEventListener('click', function () { goTo(idx + 1) })
    if (pauseBtn) pauseBtn.addEventListener('click', function () { userPaused = !userPaused; label(); run() })
    track.addEventListener('scroll', function () {
      if (!raf) raf = window.requestAnimationFrame(function () { raf = 0; mark() })
    }, { passive: true })
    var hold = function (v) { return function () { held = v; run() } }
    car.addEventListener('mouseenter', hold(true))
    car.addEventListener('mouseleave', function () { held = car.contains(document.activeElement); run() })
    car.addEventListener('focusin', hold(true))
    car.addEventListener('focusout', hold(false))
    car.addEventListener('touchstart', hold(true), { passive: true })
    car.addEventListener('touchend', hold(false), { passive: true })
    document.addEventListener('visibilitychange', run)
    listen(reduce, function () { label(); run() })
    window.addEventListener('resize', measure)
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) { inView = entries[entries.length - 1].isIntersecting; run() }, { threshold: 0.3 }).observe(car)
    }
    measure()
  })
})()
