/**
 * Draws the past year of GitHub contributions into assets/graph.svg and
 * assets/graph-phone.svg. The workflow in .github/workflows runs it every day.
 * If GitHub can't be reached, it stops and the old pictures stay.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const LOGIN = 'RJSIN147';
const token = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
if (!token) throw new Error('Set GITHUB_TOKEN or GH_TOKEN');

const query = `query($login: String!) { user(login: $login) { contributionsCollection { contributionCalendar {
  totalContributions weeks { contributionDays { date contributionCount } } } } } }`;
const res = await fetch('https://api.github.com/graphql', {
  method: 'POST',
  headers: { authorization: `bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify({ query, variables: { login: LOGIN } }),
  signal: AbortSignal.timeout(20000),
});
const { data, errors } = await res.json();
if (!data?.user) throw new Error(errors?.[0]?.message ?? `GitHub answered ${res.status}`);

const calendar = data.user.contributionsCollection.contributionCalendar;
const weeks = calendar.weeks.map((w) => w.contributionDays.reduce((n, d) => n + d.contributionCount, 0));
const months = [];
for (const { date, contributionCount } of calendar.weeks.flatMap((w) => w.contributionDays)) {
  const key = date.slice(0, 7);
  if (months.at(-1)?.key !== key) months.push({ key, days: 0, count: 0 });
  months.at(-1).days++;
  months.at(-1).count += contributionCount;
}
const title = `${calendar.totalContributions} GitHub contributions, past year`;

const font = readFileSync(new URL('departure-mono.woff2', import.meta.url)).toString('base64');
const C = { ground: '#0c0c0f', hot: '#e2f4ff', lit: '#a4d8ff', soft: '#93b9d6', line: '#3f6fb8', mean: '#5b93f0' };
const text = (x, y, s, size = 14, fill = C.soft, extra = '') => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${extra}>${s}</text>`;
const frame = (x, y, w, h) => `<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" fill="none" stroke="${C.line}"/>`;

const last = weeks.length - 1;
const most = Math.max(...weeks, 1);
const average = weeks.map((_, i) => {
  const span = weeks.slice(Math.max(0, i - 3), i + 1);
  return span.reduce((a, b) => a + b, 0) / span.length;
});
/** Smooth curve through every value that never dips below or overshoots one. */
function curve(v) {
  const d = v.slice(1).map((n, i) => n - v[i]);
  const m = v.map((_, i) => (i === 0 || i === last || d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  return (x) => {
    const i = Math.min(last - 1, Math.floor(x)), t = x - i, u = 1 - t;
    return v[i] * (1 + 2 * t) * u * u + m[i] * t * u * u + v[i + 1] * t * t * (3 - 2 * t) - m[i + 1] * t * t * u;
  };
}

function draw({ width, height, side, phone }) {
  const w = width - side * 2, top = phone ? 66 : 48, h = height - top - (phone ? 58 : 54);
  // Square-root scale, so quiet weeks stay visible beside a very busy one.
  const up = (n) => Math.sqrt(Math.max(0, n) / most);
  const y = (n) => top + h - 10 - up(n) * (h - 28);
  const path = (f, stepped) => {
    let d = '';
    for (let i = 0; i <= w; i += 2) {
      const at = y(f((i / w) * last));
      const q = stepped ? Math.round(at / 2) * 2 : at.toFixed(1);
      d += i ? (stepped ? `V${q}H${side + i}` : `L${side + i} ${q}`) : `M${side} ${q}`;
    }
    return d;
  };
  const ticks = [500, 250, 100, 50, 10, 2].filter((n) => n <= most * 0.97)
    .reduce((kept, n) => (kept.every((k) => up(k) - up(n) > 0.17) ? [...kept, n] : kept), []);

  let o = text(side, 32, title, 16.5, C.hot);
  const key = (x, ky, color, s) => `<rect x="${x}" y="${ky - 7}" width="18" height="3" fill="${color}"/>${text(x + 26, ky, s)}`;
  o += phone ? key(side, 54, C.hot, 'Weekly') + key(side + 104, 54, C.mean, '4-week avg')
    : key(side + w - 224, 32, C.hot, 'Weekly') + key(side + w - 118, 32, C.mean, '4-week avg');
  const cols = Math.round(w / 28);
  for (let c = 1; c < cols; c++) o += `<rect x="${Math.round(side + (c / cols) * w)}" y="${top}" width="2" height="${h}" fill="${C.line}" opacity=".34"/>`;
  for (const n of [0, ...ticks]) o += `<rect x="${side}" y="${Math.round(y(n))}" width="${w}" height="2" fill="${C.line}" opacity=".5"/>`;
  for (const [id, values, color] of [['avg', average, C.mean], ['week', weeks, C.hot]]) {
    const f = curve(values);
    o += `<g fill="none" stroke-linejoin="round"><path id="${id}" d="${path(f)}" stroke="${C.line}" stroke-width="16" opacity=".2"/><path d="${path(f)}" stroke="${C.line}" stroke-width="8" opacity=".42"/><path d="${path(f, true)}" stroke="${color}" stroke-width="3"/></g>`;
  }
  for (const n of ticks) o += `<rect x="${side + 5}" y="${y(n) - 7}" width="${String(n).length * 9 + 8}" height="16" fill="${C.ground}"/>${text(side + 9, y(n) + 6, n)}`;
  o += frame(side, top, w, h);
  // A bright point with a short tail travels along the weekly line.
  o += '<g class="moving">';
  for (let k = 0; k < 6; k++) {
    const s = k ? 4 : 8;
    o += `<rect x="${-s / 2}" y="${-s / 2}" width="${s}" height="${s}" fill="${k ? C.lit : '#fff'}" opacity="${(1 - k * 0.16).toFixed(2)}"><animateMotion dur="9s" begin="${(k * 0.045 - 9).toFixed(3)}s" repeatCount="indefinite"><mpath href="#week"/></animateMotion></rect>`;
  }
  o += '</g>';
  const days = months.reduce((n, m) => n + m.days, 0);
  let passed = 0;
  months.forEach((m, i) => {
    const x = (side + ((passed + m.days / 2) / days) * w).toFixed(1);
    passed += m.days;
    // Skip a part month too narrow for its label. Phones show every other month.
    if (m.days < 12 || (phone && (months.length - 1 - i) % 2)) return;
    const name = new Date(`${m.key}-01T00:00:00Z`).toLocaleString('en', { month: 'short', timeZone: 'UTC' });
    o += text(x, top + h + 20, name, 14, C.soft, 'text-anchor="middle"') + text(x, top + h + 38, m.count, 14, C.hot, 'text-anchor="middle"');
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${title}">
<style>@font-face{font-family:D;src:url(data:font/woff2;base64,${font})}text{font-family:D,monospace;white-space:pre}@media (prefers-reduced-motion:reduce){.moving{display:none}}</style>
<defs><pattern id="scan" width="3" height="3" patternUnits="userSpaceOnUse"><rect width="3" height="1" fill="#000" opacity=".24"/></pattern></defs>
<rect width="${width}" height="${height}" fill="${C.ground}"/>${o}${frame(0, 0, width, height)}<rect width="${width}" height="${height}" fill="url(#scan)"/>
</svg>
`;
}

const save = (name, svg) => writeFileSync(new URL(`../assets/${name}`, import.meta.url), svg);
save('graph.svg', draw({ width: 846, height: 240, side: 20 }));
save('graph-phone.svg', draw({ width: 400, height: 262, side: 16, phone: true }));
console.log(title);
