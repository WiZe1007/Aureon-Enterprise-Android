(() => {
  const stages = document.querySelectorAll('.hero-card-stack');
  const palettes = {
    dark: { lime: [199, 255, 0], champagne: [233, 220, 185], frost: [219, 234, 226], highlight: [245, 248, 231] },
    light: { lime: [75, 102, 0], champagne: [91, 104, 82], frost: [86, 108, 120], highlight: [34, 50, 36] }
  };
  const color = (rgb, opacity) => `rgba(${rgb.join(',')},${Math.max(0, Math.min(1, opacity))})`;
  const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
  const ease = value => value * value * (3 - 2 * value);
  const tau = Math.PI * 2;

  stages.forEach(stage => {
    const canvas = stage.querySelector('[data-orbital-field]');
    const core = stage.querySelector('[data-orbit-core], .developer-badge');
    const context = canvas?.getContext('2d', { alpha: true });
    if (!canvas || !core || !context) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const controller = new AbortController();
    const { signal } = controller;
    let lightTheme = document.documentElement?.dataset?.theme === 'light';
    let palette = lightTheme ? palettes.light : palettes.dark;
    const nodeNames = ['accounts', 'review', 'payment', 'trust'];
    const fallback = ['.top-card', '.ios-notification', '.ios-wallet-card', '.bottom-card'];
    const nodes = nodeNames.map((name, index) => ({
      name, element: stage.querySelector(`[data-orbit-node="${name}"]`) || stage.querySelector(fallback[index]),
      x: 0, y: 0, float: null
    })).filter(node => node.element);
    const rings = [
      { radius: 1, flatten: .51, angle: -.52, speed: .15, offset: .35, tint: 'lime' },
      { radius: 1.055, flatten: .61, angle: .72, speed: -.115, offset: 2.8, tint: 'champagne' },
      { radius: .91, flatten: .79, angle: -1.13, speed: .09, offset: 4.8, tint: 'frost' }
    ];
    let width = 0;
    let height = 0;
    let center = { x: 0, y: 0, radius: 80 };
    let radius = 150;
    let frame = 0;
    let measureFrame = 0;
    let dirty = true;
    let visible = !('IntersectionObserver' in window);
    let disposed = false;
    let elapsed = 0;
    let previous = 0;
    let lastPaint = -100;
    let nextPulse = 1.25;
    let pulseIndex = 0;
    let pulse = null;
    let selected = 'accounts';

    const floatOffset = node => {
      const animation = node.float;
      if (!animation || reduced.matches) return 0;
      const timing = animation.effect?.getTiming();
      const duration = Number(timing?.duration) || 6000;
      const phase = ((Number(animation.currentTime) - (Number(timing?.delay) || 0)) / duration) % 1;
      return -4 + Math.cos(phase * tau) * 4;
    };

    function measure() {
      dirty = false;
      // Read all geometry together; drawing never asks the DOM for layout.
      const bounds = stage.getBoundingClientRect();
      const coreBounds = core.getBoundingClientRect();
      const nodeBounds = nodes.map(node => node.element.getBoundingClientRect());
      width = bounds.width;
      height = bounds.height;
      if (!width || !height) return;
      center = {
        x: coreBounds.left - bounds.left + coreBounds.width / 2,
        y: coreBounds.top - bounds.top + coreBounds.height / 2,
        radius: Math.min(coreBounds.width, coreBounds.height) / 2
      };
      nodes.forEach((node, index) => {
        node.float = node.element.getAnimations().find(animation => animation.animationName === 'card-float') || null;
        node.x = nodeBounds[index].left - bounds.left + nodeBounds[index].width / 2;
        node.y = nodeBounds[index].top - bounds.top + nodeBounds[index].height / 2 - floatOffset(node);
      });
      radius = Math.min(width * .46, height * .365);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function pointOnRing(ring, theta, time) {
      const roll = ring.angle + Math.sin(time * .09 + ring.offset) * .075;
      const size = radius * ring.radius;
      const x = Math.cos(theta) * size;
      const y = Math.sin(theta) * size * ring.flatten;
      const z = Math.sin(theta) * size * Math.sqrt(1 - ring.flatten ** 2);
      const perspective = 740 / (740 + z);
      return {
        x: center.x + (x * Math.cos(roll) - y * Math.sin(roll)) * perspective,
        y: center.y + (x * Math.sin(roll) + y * Math.cos(roll)) * perspective,
        depth: (Math.sin(theta) + 1) / 2
      };
    }

    function ringPath(ring, from, to, time, count = 110) {
      context.beginPath();
      for (let index = 0; index <= count; index += 1) {
        const point = pointOnRing(ring, from + (to - from) * index / count, time);
        if (index === 0) context.moveTo(point.x, point.y);
        else context.lineTo(point.x, point.y);
      }
    }

    function outsideCore(draw) {
      context.save();
      // Clip the rear plane, including its glow, out of the core silhouette.
      // This keeps the glass centre opaque to far-side arcs without painting a disc.
      context.beginPath();
      context.rect(0, 0, width, height);
      context.moveTo(center.x + center.radius + 5, center.y);
      context.arc(center.x, center.y, center.radius + 5, 0, tau, true);
      context.clip('evenodd');
      draw();
      context.restore();
    }

    function drawRing(ring, time, front) {
      const tint = palette[ring.tint];
      // Positive z projects smaller and lies behind the core; negative z is near.
      const from = front ? Math.PI : 0;
      const to = front ? tau : Math.PI;
      context.shadowBlur = 0;
      context.lineWidth = front ? .95 : .6;
      context.strokeStyle = color(tint, front ? (lightTheme ? .38 : .26) : (lightTheme ? .13 : .085));
      ringPath(ring, from, to, time, 64);
      context.stroke();

      const theta = time * ring.speed + ring.offset;
      const direction = Math.sign(ring.speed);
      const segments = 22;
      const trailLength = .82;
      context.shadowColor = color(tint, front ? .42 : .18);
      context.shadowBlur = front ? 5 : 2;
      for (let segment = 0; segment < segments; segment += 1) {
        const progress = segment / segments;
        const tail = theta - direction * trailLength * (1 - progress);
        const head = theta - direction * trailLength * (1 - (segment + 1) / segments);
        if ((Math.sin((tail + head) / 2) < 0) !== front) continue;
        context.strokeStyle = color(tint, (.02 + progress ** 2 * .58) * (front ? 1 : .38));
        context.lineWidth = .65 + progress * .85;
        ringPath(ring, tail, head, time, 2);
        context.stroke();
      }
      if ((Math.sin(theta) < 0) !== front) { context.shadowBlur = 0; return; }
      const head = pointOnRing(ring, theta, time);
      context.fillStyle = color(tint, front ? .9 : .36);
      context.shadowBlur = front ? 8 : 3;
      context.beginPath();
      context.arc(head.x, head.y, front ? 1.8 : 1.15, 0, tau);
      context.fill();
      context.shadowBlur = 0;
      context.fillStyle = color(palette.frost, front ? .85 : .28);
      context.beginPath();
      context.arc(head.x, head.y, front ? .7 : .45, 0, tau);
      context.fill();
    }

    function curveFor(node) {
      const end = { x: node.x, y: node.y + floatOffset(node) };
      const dx = end.x - center.x;
      const dy = end.y - center.y;
      const bend = (node.name === 'review' || node.name === 'payment' ? 1 : -1) * 26;
      const length = Math.max(1, Math.hypot(dx, dy));
      return {
        end,
        control: { x: (center.x + end.x) / 2 - dy / length * bend, y: (center.y + end.y) / 2 + dx / length * bend }
      };
    }

    function curvePoint(curve, value) {
      const inverse = 1 - value;
      return {
        x: inverse ** 2 * center.x + 2 * inverse * value * curve.control.x + value ** 2 * curve.end.x,
        y: inverse ** 2 * center.y + 2 * inverse * value * curve.control.y + value ** 2 * curve.end.y
      };
    }

    function drawConnections(staticMode) {
      context.lineWidth = .65;
      context.shadowBlur = 0;
      nodes.forEach(node => {
        const curve = curveFor(node);
        context.beginPath();
        context.moveTo(center.x, center.y);
        context.quadraticCurveTo(curve.control.x, curve.control.y, curve.end.x, curve.end.y);
        context.strokeStyle = color(node.name === 'review' || node.name === 'trust' ? palette.champagne : palette.lime, staticMode && node.name === selected ? .18 : .045);
        context.stroke();
      });
    }

    function drawPulse(time) {
      if (!pulse) return;
      const age = time - pulse.at;
      if (age > 2.85) {
        pulse = null;
        nodes.forEach(node => node.element.classList.remove('is-energized'));
        return;
      }
      const node = nodes.find(item => item.name === pulse.node);
      if (!node) return;
      const tint = node.name === 'review' || node.name === 'trust' ? palette.champagne : palette.lime;
      const curve = curveFor(node);
      const incoming = age < .9;
      const phase = incoming ? 1 - ease(clamp(age / .9, 0, 1)) : ease(clamp((age - .98) / .95, 0, 1));
      const beamVisible = incoming || (age >= .98 && age <= 1.98);

      if (beamVisible) {
        context.shadowColor = color(tint, .5);
        context.shadowBlur = 7;
        for (let index = 0; index < 20; index += 1) {
          const fraction = index / 20;
          const direction = incoming ? 1 : -1;
          const start = clamp(phase + direction * .2 * (1 - fraction), 0, 1);
          const end = clamp(phase + direction * .2 * (1 - (index + 1) / 20), 0, 1);
          const a = curvePoint(curve, start);
          const b = curvePoint(curve, end);
          context.strokeStyle = color(tint, fraction ** 1.8 * .58);
          context.lineWidth = .85 + fraction * .55;
          context.beginPath();
          context.moveTo(a.x, a.y);
          context.lineTo(b.x, b.y);
          context.stroke();
        }
        const point = curvePoint(curve, phase);
        context.fillStyle = color(palette.highlight, .9);
        context.beginPath();
        context.arc(point.x, point.y, 2, 0, tau);
        context.fill();
      }

      for (let index = 0; index < 2; index += 1) {
        const progress = (age - .56 - index * .3) / 1.7;
        if (progress <= 0 || progress >= 1) continue;
        const waveRadius = center.radius * .78 + ease(progress) * (radius * 1.35 - center.radius * .78);
        context.shadowColor = color(tint, .35);
        context.shadowBlur = 6 * (1 - progress);
        context.lineWidth = 1.2 - progress * .65;
        context.strokeStyle = color(tint, (1 - progress) ** 1.8 * .28);
        context.beginPath();
        context.ellipse(center.x, center.y, waveRadius, waveRadius * .76, -.12 + index * .08, 0, tau);
        context.stroke();
      }
      context.shadowBlur = 0;
    }

    function drawSparks(time, front) {
      context.shadowBlur = 0;
      for (let index = 0; index < 9; index += 1) {
        const ring = rings[index % 3];
        const theta = index * 2.39996 + time * (index % 2 ? -.035 : .045);
        if ((Math.sin(theta) < 0) !== front) continue;
        const point = pointOnRing({ ...ring, radius: ring.radius * (1.12 + (index % 4) * .035) }, theta, time);
        const next = pointOnRing({ ...ring, radius: ring.radius * (1.12 + (index % 4) * .035) }, theta + .012, time);
        const opacity = (.055 + (Math.sin(time * .45 + index * 1.8) + 1) * .035) * (front ? 1 : .4);
        context.strokeStyle = color(palette[ring.tint], opacity);
        context.lineWidth = index % 3 ? .8 : 1.1;
        context.beginPath();
        context.moveTo(point.x, point.y);
        context.lineTo(next.x, next.y);
        context.stroke();
      }
    }

    function render(staticMode = false) {
      if (!width || !height) return;
      const time = staticMode ? .6 : elapsed;
      context.clearRect(0, 0, width, height);
      context.globalCompositeOperation = 'source-over';
      const haze = context.createRadialGradient(center.x, center.y, center.radius * .5, center.x, center.y, radius * 1.3);
      haze.addColorStop(0, color(palette.lime, .022));
      haze.addColorStop(.6, color(palette.champagne, .009));
      haze.addColorStop(1, color(palette.frost, 0));
      context.fillStyle = haze;
      context.fillRect(0, 0, width, height);
      context.lineCap = 'round';
      outsideCore(() => {
        drawConnections(staticMode);
        rings.forEach(ring => drawRing(ring, time, false));
        drawSparks(time, false);
        if (!staticMode) drawPulse(time);
      });
      rings.forEach(ring => drawRing(ring, time, true));
      drawSparks(time, true);
      context.shadowBlur = 0;
    }

    function startPulse(name, manual = false) {
      if (!nodes.some(node => node.name === name)) return;
      selected = name;
      nodes.forEach(node => node.element.classList.remove('is-energized'));
      if (reduced.matches) {
        pulse = null;
        if (dirty) measure();
        render(true);
        return;
      }
      pulse = { node: name, at: elapsed };
      if (visible && !document.hidden) nodes.find(node => node.name === name)?.element.classList.add('is-energized');
      nextPulse = elapsed + (manual ? 7.5 : 6.5);
      resume();
    }

    function tick(now) {
      frame = 0;
      if (disposed || document.hidden || !visible || reduced.matches) return;
      frame = requestAnimationFrame(tick);
      if (now - lastPaint < 1000 / 30) return;
      elapsed += Math.min(previous ? now - previous : 0, 100) / 1000;
      previous = now;
      lastPaint = now;
      if (dirty) measure();
      if (elapsed >= nextPulse) {
        startPulse(nodeNames[pulseIndex % nodeNames.length]);
        pulseIndex += 1;
      }
      render();
    }

    function stop() {
      cancelAnimationFrame(frame);
      frame = 0;
      previous = 0;
      lastPaint = -100;
      nodes.forEach(node => node.element.classList.remove('is-energized'));
    }

    function resume() {
      if (disposed || document.hidden || !visible || reduced.matches || frame) return;
      previous = 0;
      frame = requestAnimationFrame(tick);
    }

    function scheduleMeasure() {
      dirty = true;
      if (measureFrame || document.hidden || disposed) return;
      measureFrame = requestAnimationFrame(() => {
        measureFrame = 0;
        if (disposed) return;
        measure();
        render(reduced.matches || !visible);
        resume();
      });
    }

    const resizeObserver = 'ResizeObserver' in window ? new ResizeObserver(scheduleMeasure) : null;
    [stage, core, ...nodes.map(node => node.element)].forEach(element => resizeObserver?.observe(element));
    const intersectionObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
      visible = entries.some(entry => entry.isIntersecting);
      if (visible) scheduleMeasure();
      else stop();
    }, { threshold: .01 }) : null;
    intersectionObserver?.observe(stage);
    window.addEventListener('resize', scheduleMeasure, { passive: true, signal });
    document.addEventListener('aureon:languagechange', scheduleMeasure, { signal });
    document.addEventListener('aureon:themechange', event => {
      const theme = event.detail?.theme || document.documentElement?.dataset?.theme;
      lightTheme = theme === 'light';
      palette = lightTheme ? palettes.light : palettes.dark;
      if (document.hidden || disposed) return;
      if (dirty) scheduleMeasure();
      else render(reduced.matches || !visible);
    }, { signal });
    document.fonts?.addEventListener('loadingdone', scheduleMeasure, { signal });
    stage.addEventListener('aureon:orbitpulse', event => startPulse(event.detail?.node, true), { signal });
    reduced.addEventListener('change', () => {
      stop();
      pulse = null;
      scheduleMeasure();
    }, { signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        stop();
        cancelAnimationFrame(measureFrame);
        measureFrame = 0;
      } else scheduleMeasure();
    }, { signal });
    window.addEventListener('pagehide', event => {
      stop();
      cancelAnimationFrame(measureFrame);
      measureFrame = 0;
      if (event.persisted) return;
      disposed = true;
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      controller.abort();
    }, { signal });
    window.addEventListener('pageshow', event => { if (event.persisted) scheduleMeasure(); }, { signal });
    scheduleMeasure();
  });
})();
