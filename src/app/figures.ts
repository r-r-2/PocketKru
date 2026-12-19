// The stick-figure kru and the small exercise icons, as inline SVG.
import type { Icon } from '../shared/plan';
import './figures.css';

export type Pose = 'warm' | 'pushup' | 'box' | 'rest' | 'pause' | 'done' | 'cool';

const N = '#13233A';
const L = (d: string, cls = '') =>
  `<path${cls ? ` class="${cls}"` : ''} d="${d}" fill="none" stroke="${N}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`;
const head = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="6" fill="none" stroke="${N}" stroke-width="3.6"/>`;
const spark = (x: number, y: number, r: number, cls: string) =>
  `<path class="spark ${cls}" style="transform-origin:${x}px ${y}px" d="M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r} Z" fill="#FFD23F" stroke="${N}" stroke-width="1.4"/>`;

const POSES: Record<Pose, string> = {
  warm: head(30, 13) + L('M30 19 L30 46 L23 68 M30 46 L37 68 M30 28 L21 36 L27 41') + `<g class="sw">${L('M31 28 L50 9')}</g>`,
  pushup:
    `<g class="pu-on">${head(51, 45)}${L('M6 67 L42 50 L46 48 M41 51 L41 67')}</g>` +
    `<g class="pu-off">${head(51, 52)}${L('M6 67 L42 57 L46 55 M41 58 L35 52 L41 67')}</g>`,
  box:
    head(24, 13) + L('M24 19 L24 42 L14 68 M24 42 L34 55 L36 68 M24 26 L16 33 L18 25') +
    `<g class="ax-on">${L('M25 27 L55 22')}<circle cx="55" cy="22" r="3" fill="${N}"/>${L('M60 15 l5 -2 M61 22 h7 M60 29 l5 2')}</g>` +
    `<g class="ax-off">${L('M25 27 L37 32 L43 25')}</g>`,
  rest:
    `<g class="br-b">${head(30, 13)}${L('M30 19 L30 45')}<g class="br-l">${L('M30 25 L18 37')}</g><g class="br-r">${L('M30 25 L42 37')}</g></g>` +
    L('M30 45 L24 68 M30 45 L36 68') + `<g class="br-w">${L('M40 9 q4 -2 8 0 M42 3 q4 -2 8 0')}</g>`,
  pause:
    head(30, 12) + L('M30 18 L30 44 L25 67 M30 44 L35 66 M30 25 L21 33 L27 40 M30 25 L39 33 L33 40') +
    `<g class="tap">${L('M35 66 L41 66')}</g>` +
    `<circle class="dot1" cx="22" cy="0" r="1.8" fill="${N}"/><circle class="dot2" cx="28" cy="-2" r="1.8" fill="${N}"/><circle class="dot3" cx="34" cy="-4" r="1.8" fill="${N}"/>`,
  done:
    `<g class="hop">${head(30, 16)}${L('M30 22 L30 46 L20 68 M30 46 L40 68 M28 29 L10 12 M32 29 L50 12')}</g>` +
    spark(6, 22, 5, 's1') + spark(54, 6, 6, 's2') + spark(52, 38, 4, 's3'),
  cool:
    head(30, 12) +
    `<g class="wk-on">${L('M30 18 L29 44 L21 68 M29 44 L38 66 M30 24 L22 36 M30 24 L39 34')}</g>` +
    `<g class="wk-off">${L('M30 18 L29 44 L37 68 M29 44 L22 66 M30 24 L38 36 M30 24 L21 34')}</g>`,
};

export function figure(pose: Pose, height = 100): string {
  const w = Math.round((height * 60) / 70);
  return `<svg class="pk-fig" width="${w}" height="${height}" viewBox="0 0 60 70" aria-hidden="true">${POSES[pose]}</svg>`;
}

export function icon(kind: Icon, size = 36): string {
  const st = `fill="none" stroke="${N}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"`;
  const d: Record<Icon, string> = {
    row: `<circle cx="11" cy="10" r="3.4" ${st}/><path d="M14 13 L29 19 L27 36 M29 19 L33 36 M19 15 L19 25" ${st}/><rect x="15" y="25" width="8" height="7" rx="1.5" ${st}/>`,
    push: `<circle cx="33" cy="17" r="3.4" ${st}/><path d="M29 20 L4 30 M27 21 L27 32 M2 32 L38 32" ${st}/>`,
    squat: `<circle cx="18" cy="6" r="3.4" ${st}/><path d="M18 10 L16 22 L27 24 L25 36 M18 13 L32 14" ${st}/>`,
    box: `<circle cx="15" cy="8" r="3.4" ${st}/><path d="M16 12 L18 26 L11 37 M18 26 L26 37 M17 16 L32 14 M17 16 L23 22" ${st}/><circle cx="34" cy="14" r="2.6" fill="${N}"/>`,
    walk: `<circle cx="20" cy="6" r="3.4" ${st}/><path d="M20 10 L19 24 L13 37 M19 24 L26 36 M20 14 L13 21 M20 14 L27 20" ${st}/>`,
  };
  return `<svg width="${size}" height="${size}" viewBox="0 0 40 40" aria-hidden="true">${d[kind]}</svg>`;
}

export const PAUSE_GLYPH = `<svg width="14" height="18" viewBox="0 0 14 18" aria-hidden="true"><rect width="5" height="18" fill="${N}"/><rect x="9" width="5" height="18" fill="${N}"/></svg>`;
