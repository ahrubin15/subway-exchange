(() => {
  'use strict';
  const { priceMarket, ppm, unitsPerContract } = window.SXHybridOdds;
  const element = id => document.getElementById(id);
  const baseline = element('baseline');
  const canvas = element('chart');
  const form = element('fill');
  const fills = [];
  const points = [];
  const activity = [];
  const precision = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  const percentage = value => `${(100 * value / ppm).toFixed(2)}%`;
  const movement = value => `${value > 0 ? '+' : value < 0 ? '−' : ''}${(100 * Math.abs(value) / ppm).toFixed(2)} pts`;
  const qty = value => precision.format(value / unitsPerContract);
  const price = () => priceMarket(Math.round(Number(baseline.value) * ppm / 100), fills);
  const asks = fair => ({ YES: Math.min(ppm - 1, fair + 20000), NO: Math.min(ppm - 1, ppm - fair + 20000) });

  function draw() {
    const { width, height } = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    if (!width || !height || !ctx) return;
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.scale(scale, scale);

    const visible = points.slice(-24);
    const odds = visible.flatMap(point => [point.baseline, point.hybrid]);
    const floor = Math.max(0, Math.floor((Math.min(...odds) - 50000) / 50000) * 50000);
    const ceiling = Math.min(ppm, Math.ceil((Math.max(...odds) + 50000) / 50000) * 50000);
    const left = 4, right = width - 42, top = 10, bottom = height - 17;
    const y = value => bottom - (value - floor) * (bottom - top) / (ceiling - floor);
    const x = index => visible.length === 1 ? left + 10 : left + (right - left) * index / (visible.length - 1);
    ctx.font = '11px system-ui';
    ctx.textBaseline = 'middle';
    const gridInterval = Math.max(50000, Math.ceil((ceiling - floor) / 250000) * 50000);
    for (let value = floor; value <= ceiling; value += gridInterval) {
      ctx.strokeStyle = '#35414e';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, y(value));
      ctx.lineTo(right, y(value));
      ctx.stroke();
      ctx.fillStyle = '#a6b2c2';
      ctx.fillText(`${value * 100 / ppm}%`, right + 7, y(value));
    }

    function trace(key, color, dotted) {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = dotted ? 1.5 : 2.4;
      ctx.setLineDash(dotted ? [5, 4] : []);
      ctx.beginPath();
      visible.forEach((point, index) => {
        if (index === 0) ctx.moveTo(x(index), y(point[key]));
        else ctx.lineTo(x(index), y(point[key]));
      });
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(x(visible.length - 1), y(visible.at(-1)[key]), dotted ? 3 : 3.5, 0, 2 * Math.PI);
      ctx.fill();
    }
    trace('hybrid', '#83e3b6', false);
    trace('baseline', '#aab7ca', true);
  }

  function render() {
    const result = price();
    const original = result.fairYesPpm - result.shiftPpm;
    const quote = asks(result.fairYesPpm);
    element('historical').textContent = percentage(original);
    element('hybrid').textContent = percentage(result.fairYesPpm);
    element('shift').textContent = movement(result.shiftPpm);
    element('shift').className = result.shiftPpm > 0 ? 'rise' : result.shiftPpm < 0 ? 'fall' : '';
    element('baseline-value').textContent = `${Number(baseline.value).toFixed(1)}%`;
    element('ask-yes').textContent = percentage(quote.YES);
    element('ask-no').textContent = percentage(quote.NO);
    element('volume-yes').textContent = qty(result.yesVolumeMinor);
    element('volume-no').textContent = qty(result.noVolumeMinor);
    return result;
  }

  function record(label) {
    const current = render();
    const previous = points.at(-1);
    points.push({ baseline: current.fairYesPpm - current.shiftPpm, hybrid: current.fairYesPpm });
    if (label) {
      const change = movement(current.fairYesPpm - previous.hybrid);
      const outcome = `${percentage(current.fairYesPpm)} hybrid YES · ${change}`;
      const entry = document.createElement('li');
      const title = document.createElement('span');
      title.textContent = label;
      const result = document.createElement('small');
      result.textContent = outcome;
      entry.append(title, result);
      activity.unshift(entry);
      element('activity').replaceChildren(...activity.slice(0, 12));
      element('empty').hidden = true;
      element('announcement').textContent = `${label}. ${outcome}`;
    }
    canvas.setAttribute('aria-label', `Odds after each update. Latest historical plus MTA estimate ${percentage(points.at(-1).baseline)}. Latest hybrid estimate ${percentage(current.fairYesPpm)}.`);
    draw();
  }

  baseline.addEventListener('input', render);
  baseline.addEventListener('change', () => {
    const current = Math.round(Number(baseline.value) * ppm / 100);
    if (current !== points.at(-1).baseline) record(`MTA forecast updated to ${percentage(current)}`);
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const rider = element('rider');
    const playerId = rider.value;
    const side = event.submitter?.value;
    if (!side) return;
    const grossWinMinor = Math.round(element('contracts').valueAsNumber * unitsPerContract);
    const previousAsk = asks(price().fairYesPpm)[side];
    const stakeMinor = Math.round(grossWinMinor * previousAsk / ppm);
    fills.push({ playerId, side, grossWinMinor });
    record(`${rider.selectedOptions[0].textContent} bought ${qty(grossWinMinor)} ${side} at ${percentage(previousAsk)} (${qty(stakeMinor)} T)`);
  });
  element('reset').addEventListener('click', () => {
    form.reset();
    baseline.value = 60;
    fills.length = points.length = activity.length = 0;
    element('activity').replaceChildren();
    element('empty').hidden = false;
    element('announcement').textContent = 'Simulation reset.';
    record();
  });
  record();
  new ResizeObserver(draw).observe(canvas);
})();
