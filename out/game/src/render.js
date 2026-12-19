// Drawing only: the world's state and the current screen in, pixels out. Nothing here mutates
// gameplay state. The 1280x720 logical playfield is scaled to fit the window and centred; the
// margin, if any, is filled with the deepest sky colour.
//
// The flight corridor uses a simple pseudo-3D projection: each object has (depth, lateral,
// altitude) in world units measured from the plane's own position, and project() turns that into
// a screen (x, y, scale). Depth is distance ahead of the plane along the course; lateral is
// sideways offset; altitude is height offset. Things further ahead project smaller and nearer the
// vanishing point (the sun, sitting on the horizon); things behind the plane or too close are not
// drawn.
import { FIELD, PALETTE, FONT_DISPLAY, FONT_HUD, PLANE, HULL, RING, ROUTES, RUNWAY } from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_DELIVERED = 'delivered';
export const SCREEN_CRASHED = 'crashed';
export const SCREEN_DARK = 'dark';

const HORIZON = FIELD.horizonY;
const VANISH_X = FIELD.width * 0.5;
// How strongly depth shrinks things: scale is 1 at depth 0 and decays toward 0 as depth grows,
// reaching ~0.5 at depth = FOCAL. This (not the old formula) is what keeps a close object from
// blowing up to screen-filling size: scale is bounded in (0, 1].
const FOCAL = 300;
// World-units-to-pixels spread for lateral/altitude offsets, applied on top of scale. Chosen so a
// ring (radius 15) at a mid-approach depth reads as a human-sized hoop, not a wall or a pinprick.
const SPREAD = 9;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
function lerp(a, b, t) {
  return a + (b - a) * t;
}
function easeOut(t) {
  return 1 - (1 - t) * (1 - t);
}

/** Project a world point relative to the plane into screen space. depth must be > 1 to be visible. */
function project(depth, lateral, altitude, planeLateral, planeAltitude) {
  const d = Math.max(1, depth);
  const scale = FOCAL / (d + FOCAL);
  const x = VANISH_X + (lateral - planeLateral) * scale * SPREAD;
  const y = HORIZON - (altitude - planeAltitude) * scale * SPREAD + (1 - scale) * 70;
  return { x, y, scale };
}

function hexToRgb(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbMix(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return `rgb(${Math.round(lerp(ca[0], cb[0], t))},${Math.round(lerp(ca[1], cb[1], t))},${Math.round(lerp(ca[2], cb[2], t))})`;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  let frameCount = 0;

  function resize() {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const cssWidth = window.innerWidth;
    const cssHeight = window.innerHeight;
    canvas.style.width = cssWidth + 'px';
    canvas.style.height = cssHeight + 'px';
    canvas.width = Math.round(cssWidth * ratio);
    canvas.height = Math.round(cssHeight * ratio);

    const fit = Math.max(cssWidth / FIELD.width, cssHeight / FIELD.height);
    view.scale = fit * ratio;
    view.x = (canvas.width - FIELD.width * view.scale) / 2;
    view.y = (canvas.height - FIELD.height * view.scale) / 2;
  }

  const fonts = new Map();
  function font(size, family) {
    const key = size + (family || '');
    if (!fonts.has(key)) fonts.set(key, `${size}px ${family || FONT_HUD}`);
    return fonts.get(key);
  }
  function text(value, x, y, size, color, align, family, weight) {
    context.font = (weight ? weight + ' ' : '') + font(size, family);
    context.fillStyle = color;
    context.textAlign = align || 'left';
    context.fillText(value, x, y);
  }
  function strokeText(value, x, y, size, color, lineColor, lineWidth, align, family, weight) {
    context.font = (weight ? weight + ' ' : '') + font(size, family);
    context.textAlign = align || 'left';
    context.lineWidth = lineWidth;
    context.strokeStyle = lineColor;
    context.strokeText(value, x, y);
    context.fillStyle = color;
    context.fillText(value, x, y);
  }

  function lightFraction(state) {
    return clamp(state.lightRemaining / Math.max(1, state.lightTotal), 0, 1);
  }

  function drawSky(light) {
    const darken = (1 - light) * 0.22;
    const g = context.createLinearGradient(0, 0, 0, FIELD.height);
    g.addColorStop(0, rgbMix(PALETTE.skyTop, '#02010a', darken));
    g.addColorStop(0.35, rgbMix(PALETTE.skyUpper, '#0a0518', darken));
    g.addColorStop(0.62, rgbMix(PALETTE.skyMid, '#140a22', darken));
    g.addColorStop(0.82, rgbMix(PALETTE.skyLower, '#201026', darken));
    g.addColorStop(1, rgbMix(PALETTE.skyHorizon, '#2a1830', darken));
    context.fillStyle = g;
    context.fillRect(0, 0, FIELD.width, HORIZON + 40);
  }

  function drawSun(light, time) {
    const sunY = HORIZON - 10 + (1 - light) * 170;
    const sunX = VANISH_X;
    const r = 86;
    const glow = context.createRadialGradient(sunX, sunY, 0, sunX, sunY, r * 2.6);
    glow.addColorStop(0, 'rgba(255,240,205,0.9)');
    glow.addColorStop(0.35, 'rgba(255,190,120,0.45)');
    glow.addColorStop(1, 'rgba(255,150,80,0)');
    context.fillStyle = glow;
    context.beginPath();
    context.arc(sunX, sunY, r * 2.6, 0, Math.PI * 2);
    context.fill();

    const core = context.createRadialGradient(sunX, sunY, 0, sunX, sunY, r);
    core.addColorStop(0, PALETTE.sunCore);
    core.addColorStop(0.7, PALETTE.sun);
    core.addColorStop(1, '#ffb15c');
    context.fillStyle = core;
    context.beginPath();
    context.arc(sunX, sunY, r, 0, Math.PI * 2);
    context.fill();

    context.fillStyle = 'rgba(40,20,40,0.28)';
    for (let i = 0; i < 5; i += 1) {
      const cx = ((time * 6 + i * 260) % (FIELD.width + 300)) - 150;
      const cy = HORIZON - 170 + i * 42;
      context.beginPath();
      context.ellipse(cx, cy, 130, 20, 0, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawCanyonLayer(baseY, amplitude, color, phase, segments) {
    context.fillStyle = color;
    context.beginPath();
    context.moveTo(0, FIELD.height);
    context.lineTo(0, baseY);
    for (let i = 0; i <= segments; i += 1) {
      const x = (FIELD.width / segments) * i;
      const y = baseY - Math.abs(Math.sin(i * 0.9 + phase) * amplitude) - Math.abs(Math.cos(i * 0.37 + phase * 1.7) * amplitude * 0.5);
      context.lineTo(x, y);
    }
    context.lineTo(FIELD.width, FIELD.height);
    context.closePath();
    context.fill();
  }

  function drawTerrain(state, light) {
    const canyonDarken = (1 - light) * 0.28;
    const groundY = FIELD.height - 180;
    drawCanyonLayer(HORIZON + 70, 46, rgbMix(PALETTE.canyonFar, '#140a1c', canyonDarken), 1.1, 14);
    drawCanyonLayer(HORIZON + 130, 60, rgbMix(PALETTE.canyonMid, '#140a1c', canyonDarken), 2.4, 12);
    drawCanyonLayer(groundY + 10, 70, rgbMix(PALETTE.canyonNear, '#140a1c', canyonDarken), 0.4, 10);

    context.save();
    context.beginPath();
    context.moveTo(VANISH_X - 6, HORIZON + 4);
    context.lineTo(VANISH_X + 6, HORIZON + 4);
    context.lineTo(FIELD.width * 0.82, FIELD.height);
    context.lineTo(FIELD.width * 0.18, FIELD.height);
    context.closePath();
    context.clip();
    const rg = context.createLinearGradient(0, HORIZON, 0, FIELD.height);
    rg.addColorStop(0, rgbMix(PALETTE.riverDeep, '#060a12', (1 - light) * 0.25));
    rg.addColorStop(1, rgbMix(PALETTE.river, '#0a2a2c', (1 - light) * 0.28));
    context.fillStyle = rg;
    context.fillRect(0, HORIZON, FIELD.width, FIELD.height - HORIZON);
    context.fillStyle = `rgba(255,220,170,${0.22 * light + 0.06})`;
    context.fillRect(VANISH_X - 10, HORIZON, 20, FIELD.height - HORIZON);
    context.restore();

    context.fillStyle = rgbMix('#3a2030', '#0c0712', (1 - light) * 0.28);
    context.fillRect(0, groundY + 40, FIELD.width, FIELD.height - groundY - 40);

    context.fillStyle = rgbMix(PALETTE.mesa, '#180d1a', (1 - light) * 0.28);
    const mesaSeeds = [0.15, 0.3, 0.72, 0.86];
    for (let i = 0; i < mesaSeeds.length; i += 1) {
      const mx = FIELD.width * mesaSeeds[i];
      const w = 70 + (i % 2) * 30;
      const h = 60 + (i % 3) * 14;
      const my = HORIZON + 40 + (i % 2) * 20;
      context.fillRect(mx - w / 2, my - h, w, h);
      context.fillRect(mx - w / 3, my - h - 14, w * 0.66, 14);
    }
  }

  function drawHouses(state, planeLateral, planeAltitude, light) {
    for (const h of state.houses) {
      if (!h.active) continue;
      const depth = h.depth - state.distance;
      if (depth < 5 || depth > 900) continue;
      const p = project(depth, h.lateral, -30, planeLateral, planeAltitude);
      if (p.scale < 0.02) continue;
      const w = 10 * p.scale * SPREAD;
      const hgt = 8 * p.scale * SPREAD;
      context.fillStyle = rgbMix('#2a1826', '#0a0610', (1 - light) * 0.3);
      context.fillRect(p.x - w / 2, p.y - hgt, w, hgt);
      if (h.lit) {
        const flick = 0.6 + 0.4 * Math.sin(frameCount * 0.07 + h.flicker);
        context.fillStyle = `rgba(255,215,122,${(0.5 + 0.5 * flick) * clamp(1.3 - light, 0.15, 1)})`;
        context.fillRect(p.x - w * 0.18, p.y - hgt * 0.65, w * 0.36, hgt * 0.3);
      }
    }
  }

  function drawBirds(state, planeLateral, planeAltitude) {
    context.strokeStyle = 'rgba(20,10,20,0.6)';
    context.lineWidth = 2;
    for (const b of state.birds) {
      if (!b.active) continue;
      const depth = b.depth - state.distance;
      if (depth < 5 || depth > 700) continue;
      const p = project(depth, b.lateral, b.altitude + Math.sin(frameCount * 0.05 * b.speed + b.phase) * 3, planeLateral, planeAltitude);
      if (p.scale < 0.05) continue;
      const flap = Math.sin(frameCount * 0.3 * b.speed + b.phase) * 4 * p.scale;
      const s = 6 * p.scale + 2;
      context.beginPath();
      context.moveTo(p.x - s, p.y - flap);
      context.lineTo(p.x, p.y + 2);
      context.lineTo(p.x + s, p.y - flap);
      context.stroke();
    }
  }

  function drawRing(r, planeLateral, planeAltitude, isNext, time) {
    const depth = r.depth - 0;
    if (depth < -40 || depth > RING.approachDistance) return;
    const p = project(depth, r.lateral, r.altitude, planeLateral, planeAltitude);
    if (p.scale < 0.015) return;
    const radius = Math.min(190, Math.max(3, RING.radius * p.scale * SPREAD));
    if (radius < 1.2) return;
    const pulse = 0.85 + 0.15 * Math.sin(time * 5 + r.index);

    if (isNext) {
      const beamW = Math.max(6, radius * 0.5);
      const grad = context.createLinearGradient(p.x, p.y, p.x, FIELD.height);
      grad.addColorStop(0, 'rgba(255,220,140,0.5)');
      grad.addColorStop(1, 'rgba(255,220,140,0)');
      context.fillStyle = grad;
      context.fillRect(p.x - beamW / 2, p.y, beamW, FIELD.height - p.y);
    }

    const glow = context.createRadialGradient(p.x, p.y, radius * 0.7, p.x, p.y, radius * 1.35);
    glow.addColorStop(0, `rgba(255,222,140,${0.5 * pulse})`);
    glow.addColorStop(1, 'rgba(255,180,80,0)');
    context.fillStyle = glow;
    context.beginPath();
    context.arc(p.x, p.y, radius * 1.35, 0, Math.PI * 2);
    context.fill();

    context.save();
    context.lineWidth = Math.min(20, Math.max(14, radius * 0.1)) * pulse;
    context.strokeStyle = isNext ? PALETTE.ringCore : PALETTE.ring;
    context.beginPath();
    context.ellipse(p.x, p.y, radius, radius * 0.92, 0, 0, Math.PI * 2);
    context.stroke();
    context.lineWidth = Math.min(8, Math.max(4, radius * 0.035));
    context.strokeStyle = 'rgba(255,255,255,0.85)';
    context.beginPath();
    context.ellipse(p.x, p.y, radius * 0.86, radius * 0.8, 0, 0, Math.PI * 2);
    context.stroke();
    context.restore();
  }

  function drawTower(t, depthRel, planeLateral, planeAltitude, time) {
    if (depthRel < -60 || depthRel > 900) return;
    const groundP = project(depthRel, t.lateral, PLANE.minAltitude, planeLateral, planeAltitude);
    const topP = project(depthRel, t.lateral, PLANE.minAltitude + t.heightAbove, planeLateral, planeAltitude);
    if (groundP.scale < 0.015) return;
    const w = Math.min(120, Math.max(2, t.radius * groundP.scale * SPREAD));
    context.fillStyle = PALETTE.towerRock;
    context.beginPath();
    context.moveTo(groundP.x - w, FIELD.height + 40);
    context.lineTo(groundP.x - w * 0.4, topP.y);
    context.lineTo(groundP.x + w * 0.4, topP.y);
    context.lineTo(groundP.x + w, FIELD.height + 40);
    context.closePath();
    context.fill();

    context.fillStyle = PALETTE.towerCloud;
    for (let i = 0; i < 3; i += 1) {
      const a = time * 1.4 + t.seed + i * 2.1;
      const ox = Math.cos(a) * w * 0.5;
      context.beginPath();
      context.ellipse(groundP.x + ox, topP.y - i * 4, w * 0.75, w * 0.3, 0, 0, Math.PI * 2);
      context.fill();
    }
    if (Math.sin(time * 9 + t.flicker) > 0.965) {
      context.strokeStyle = PALETTE.lightning;
      context.lineWidth = 2;
      context.beginPath();
      context.moveTo(groundP.x, topP.y);
      context.lineTo(groundP.x + 6, topP.y + 16);
      context.lineTo(groundP.x - 4, topP.y + 28);
      context.stroke();
    }
  }

  function drawPlane(state, shakeX, shakeY, sizeScale) {
    const scale = sizeScale || 1;
    const plane = state.plane;
    const cx = VANISH_X + shakeX;
    const cy = FIELD.height - 192 * scale + shakeY;
    const bank = plane.bank;

    context.save();
    context.translate(cx, cy);
    context.scale(scale, scale);
    context.rotate(bank * 0.9);

    const rim = context.createRadialGradient(0, -6, 4, 0, -6, 78);
    rim.addColorStop(0, 'rgba(255,210,150,0.35)');
    rim.addColorStop(1, 'rgba(255,210,150,0)');
    context.fillStyle = rim;
    context.beginPath();
    context.arc(0, -6, 78, 0, Math.PI * 2);
    context.fill();

    if (plane.boostActive) {
      context.strokeStyle = 'rgba(255,240,220,0.5)';
      context.lineWidth = 2;
      for (let i = -2; i <= 2; i += 1) {
        context.beginPath();
        context.moveTo(-30 + i * 8, 40 + Math.abs(i) * 4);
        context.lineTo(-10 + i * 8, 80 + Math.abs(i) * 4);
        context.stroke();
      }
    }

    if (plane.hull < HULL.max) {
      context.fillStyle = 'rgba(70,60,60,0.35)';
      for (let i = 0; i < 3; i += 1) {
        context.beginPath();
        context.arc(-6 - i * 5, 20 + i * 10, 7 + i * 3, 0, Math.PI * 2);
        context.fill();
      }
    }

    context.fillStyle = PALETTE.planeDark;
    context.beginPath();
    context.ellipse(0, 18, 64, 9, 0, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = PALETTE.planeDark;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(-30, -4);
    context.lineTo(-34, 16);
    context.moveTo(30, -4);
    context.lineTo(34, 16);
    context.stroke();
    context.fillStyle = PALETTE.plane;
    context.beginPath();
    context.ellipse(0, -2, 20, 40, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.planeCream;
    context.beginPath();
    context.ellipse(0, -10, 13, 24, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.planeCream;
    context.beginPath();
    context.ellipse(0, -36, 11, 10, 0, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = PALETTE.plane;
    context.beginPath();
    context.moveTo(-3, 30);
    context.lineTo(0, 54);
    context.lineTo(10, 32);
    context.closePath();
    context.fill();
    context.fillStyle = PALETTE.hudBrass;
    context.fillRect(-26, 6, 10, 12);
    context.fillStyle = PALETTE.plane;
    context.beginPath();
    context.ellipse(0, -6, 70, 10, 0, 0, Math.PI * 2);
    context.fill();
    const spin = frameCount * 0.9;
    context.save();
    context.translate(0, -44);
    context.globalAlpha = 0.55;
    context.fillStyle = PALETTE.prop;
    context.beginPath();
    context.ellipse(0, 0, 3 + Math.abs(Math.sin(spin)) * 0, 16, 0, 0, Math.PI * 2);
    context.fill();
    context.rotate(Math.PI / 2);
    context.beginPath();
    context.ellipse(0, 0, 3, 16, 0, 0, Math.PI * 2);
    context.fill();
    context.restore();

    context.restore();
  }

  function drawParticles(state, planeLateral, planeAltitude) {
    for (const p of state.particles) {
      if (!p.active) continue;
      const depth = p.depth - state.distance;
      const proj = project(Math.max(1, depth), p.lateral, p.altitude, planeLateral, planeAltitude);
      const alpha = clamp(p.life / p.maxLife, 0, 1);
      const size = Math.max(0.6, p.size * proj.scale);
      if (p.kind === 'ring') context.fillStyle = `rgba(255,220,130,${alpha})`;
      else if (p.kind === 'feather') context.fillStyle = `rgba(240,240,250,${alpha * 0.8})`;
      else if (p.kind === 'smoke') context.fillStyle = `rgba(90,70,70,${alpha * 0.6})`;
      else context.fillStyle = `rgba(120,100,100,${alpha * 0.4})`;
      context.beginPath();
      context.arc(proj.x, proj.y, size, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawRunway(state, planeLateral, planeAltitude) {
    const remaining = Math.max(0, RUNWAY.approachDepth - (state.distance - state.routeLength));
    const stripDepth = remaining;
    const near = project(Math.max(1, stripDepth - 40), 0, PLANE.minAltitude, planeLateral, planeAltitude);
    const far = project(Math.max(1, stripDepth + 260), 0, PLANE.minAltitude, planeLateral, planeAltitude);
    context.fillStyle = 'rgba(230,220,200,0.85)';
    context.beginPath();
    context.moveTo(near.x - 30 * near.scale * SPREAD, near.y);
    context.lineTo(near.x + 30 * near.scale * SPREAD, near.y);
    context.lineTo(far.x + 10 * far.scale * SPREAD, far.y);
    context.lineTo(far.x - 10 * far.scale * SPREAD, far.y);
    context.closePath();
    context.fill();
    const lhP = project(Math.max(1, stripDepth + 260), -38, PLANE.minAltitude, planeLateral, planeAltitude);
    const h = 80 * lhP.scale;
    context.fillStyle = '#e9e2cf';
    context.fillRect(lhP.x - 6 * lhP.scale, lhP.y - h, 12 * lhP.scale, h);
    context.fillStyle = PALETTE.danger;
    context.fillRect(lhP.x - 6 * lhP.scale, lhP.y - h, 12 * lhP.scale, h * 0.3);
    const beam = context.createRadialGradient(lhP.x, lhP.y - h, 0, lhP.x, lhP.y - h, 90 * lhP.scale + 20);
    beam.addColorStop(0, 'rgba(255,245,200,0.9)');
    beam.addColorStop(1, 'rgba(255,245,200,0)');
    context.fillStyle = beam;
    context.beginPath();
    context.arc(lhP.x, lhP.y - h, 90 * lhP.scale + 20, 0, Math.PI * 2);
    context.fill();
  }

  function drawPanel(x, y, w, h) {
    context.fillStyle = PALETTE.hudPanel;
    context.strokeStyle = PALETTE.hudBrass;
    context.lineWidth = 1.5;
    context.beginPath();
    if (context.roundRect) context.roundRect(x, y, w, h, 8);
    else context.rect(x, y, w, h);
    context.fill();
    context.stroke();
  }

  function drawBar(x, y, w, h, frac, color, bg) {
    context.fillStyle = bg || 'rgba(0,0,0,0.35)';
    context.fillRect(x, y, w, h);
    context.fillStyle = color;
    context.fillRect(x, y, w * clamp(frac, 0, 1), h);
    context.strokeStyle = PALETTE.hudBrass;
    context.lineWidth = 1;
    context.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  function drawHud(state) {
    const plane = state.plane;
    drawPanel(16, 14, FIELD.width - 32, 56);
    const heading = clamp(plane.lateral / PLANE.maxLateral, -1, 1);
    text('HEADING', 32, 34, 11, PALETTE.hudDim, 'left', FONT_HUD);
    context.save();
    context.beginPath();
    context.rect(32, 40, 180, 20);
    context.clip();
    context.strokeStyle = PALETTE.hudBrass;
    context.lineWidth = 1;
    for (let i = -4; i <= 4; i += 1) {
      const x = 122 - heading * 70 + i * 22;
      context.beginPath();
      context.moveTo(x, 42);
      context.lineTo(x, i % 2 === 0 ? 58 : 50);
      context.stroke();
    }
    context.restore();
    context.strokeStyle = PALETTE.danger;
    context.beginPath();
    context.moveTo(122, 40);
    context.lineTo(122, 60);
    context.stroke();

    text(`ALT ${Math.round(plane.altitude + 40)}`, 240, 34, 13, PALETTE.hud, 'left', FONT_HUD, 'bold');
    text(`SPD ${Math.round(plane.speed)}`, 240, 52, 13, PALETTE.hud, 'left', FONT_HUD, 'bold');

    text(`MAIL ${state.mail}/${state.ringsInRoute}`, 420, 34, 13, PALETTE.hud, 'left', FONT_HUD, 'bold');
    text(`SCORE ${Math.floor(state.score)}`, 420, 52, 13, PALETTE.hud, 'left', FONT_HUD, 'bold');

    if (state.comboMult > 1.01) {
      text(`x${state.comboMult.toFixed(2)} COMBO`, 620, 34, 13, PALETTE.good, 'left', FONT_HUD, 'bold');
    }
    text(`ROUTE ${state.routeIndex + 1}/${ROUTES.length}`, 620, 52, 12, PALETTE.hudDim, 'left', FONT_HUD);

    for (let i = 0; i < HULL.max; i += 1) {
      const lit = i < plane.hull;
      context.fillStyle = lit ? PALETTE.danger : 'rgba(255,255,255,0.15)';
      const hx = FIELD.width - 190 + i * 26;
      context.beginPath();
      context.moveTo(hx, 30);
      context.bezierCurveTo(hx - 9, 20, hx - 16, 32, hx, 46);
      context.bezierCurveTo(hx + 16, 32, hx + 9, 20, hx, 30);
      context.fill();
    }
    drawBar(FIELD.width - 190, 50, 160, 8, plane.boost, PALETTE.good);
    text('BOOST', FIELD.width - 190, 44, 9, PALETTE.hudDim, 'left', FONT_HUD);

    const lf = lightFraction(state);
    drawPanel(16, FIELD.height - 46, FIELD.width - 32, 30);
    text('LIGHT LEFT', 32, FIELD.height - 27, 11, PALETTE.hudDim, 'left', FONT_HUD);
    drawBar(140, FIELD.height - 36, FIELD.width - 300, 14, lf, lf < 0.25 ? PALETTE.danger : PALETTE.sun);
    text(`${Math.ceil(state.lightRemaining)}s`, FIELD.width - 140, FIELD.height - 27, 12, PALETTE.hud, 'left', FONT_HUD, 'bold');

    const next = nextRing(state);
    if (next) {
      const rel = next.depth - state.distance;
      text(`NEXT RING ${Math.max(0, Math.round(rel))}m`, FIELD.width / 2, 88, 13, PALETTE.hudDim, 'center', FONT_HUD);
    } else if (state.phase === 1) {
      text('ALIGN WITH RUNWAY', FIELD.width / 2, 88, 13, PALETTE.good, 'center', FONT_HUD, 'bold');
    }
  }

  function nextRing(state) {
    let best = null;
    for (const r of state.rings) {
      if (!r.active || r.passed) continue;
      if (best === null || r.depth < best.depth) best = r;
    }
    return best;
  }

  function drawFloaters(floaters) {
    for (const f of floaters) {
      if (!f.active) continue;
      const alpha = clamp(f.life / f.maxLife, 0, 1);
      text(f.text, f.x, f.y, 16, `rgba(255,230,150,${alpha})`, 'center', FONT_HUD, 'bold');
    }
  }

  function drawTitle(state, time) {
    const scrim = context.createLinearGradient(0, 0, 0, FIELD.height);
    scrim.addColorStop(0, 'rgba(10,4,14,0.38)');
    scrim.addColorStop(0.42, 'rgba(10,4,14,0.22)');
    scrim.addColorStop(0.65, 'rgba(10,4,14,0.08)');
    scrim.addColorStop(1, 'rgba(10,4,14,0)');
    context.fillStyle = scrim;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    const wobble = Math.sin(time * 0.6) * 4;
    strokeText('LAST LIGHT COURIER', FIELD.width / 2, 210 + wobble, 68, PALETTE.sunCore, 'rgba(90,30,30,0.9)', 6, 'center', FONT_DISPLAY, 'bold');
    text('Thread the rings. Beat the dark.', FIELD.width / 2, 258 + wobble, 22, PALETTE.hud, 'center', FONT_DISPLAY, 'italic');

    drawPanel(FIELD.width / 2 - 280, 300, 560, 170);
    text('ARROWS / WASD  steer & climb-dive', FIELD.width / 2, 332, 16, PALETTE.text, 'center', FONT_HUD);
    text('SHIFT / CTRL  throttle up / down', FIELD.width / 2, 358, 16, PALETTE.text, 'center', FONT_HUD);
    text('SPACE  boost     P  pause     R  restart', FIELD.width / 2, 384, 16, PALETTE.text, 'center', FONT_HUD);
    text('Drag to steer on touch screens', FIELD.width / 2, 410, 14, PALETTE.muted, 'center', FONT_HUD);
    const blink = Math.sin(time * 3) > -0.2;
    if (blink) text('PRESS ENTER OR SPACE TO FLY', FIELD.width / 2, 448, 18, PALETTE.sun, 'center', FONT_HUD, 'bold');

    const best = Number.parseInt(window.localStorage?.getItem('last-light-courier.best') ?? '0', 10) || 0;
    text(`BEST SCORE ${best}`, FIELD.width / 2, 520, 14, PALETTE.hudDim, 'center', FONT_HUD);
  }

  function drawPaused() {
    context.fillStyle = 'rgba(8,4,12,0.6)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    text('PAUSED', FIELD.width / 2, FIELD.height / 2 - 10, 48, PALETTE.hud, 'center', FONT_DISPLAY, 'bold');
    text('P or Enter to resume', FIELD.width / 2, FIELD.height / 2 + 30, 18, PALETTE.muted, 'center', FONT_HUD);
  }

  function drawDelivered(state) {
    context.fillStyle = 'rgba(10,6,16,0.55)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    strokeText('MAIL DELIVERED', FIELD.width / 2, 190, 56, PALETTE.good, 'rgba(10,40,30,0.9)', 5, 'center', FONT_DISPLAY, 'bold');
    drawPanel(FIELD.width / 2 - 240, 230, 480, 230);
    text(`Final score   ${Math.floor(state.score)}`, FIELD.width / 2, 270, 20, PALETTE.text, 'center', FONT_HUD);
    text(`Mail delivered   ${state.mail}`, FIELD.width / 2, 300, 20, PALETTE.text, 'center', FONT_HUD);
    text(`Routes cleared   ${ROUTES.length}/${ROUTES.length}`, FIELD.width / 2, 330, 20, PALETTE.text, 'center', FONT_HUD);
    text(`Light remaining   ${Math.ceil(state.lightRemaining)}s`, FIELD.width / 2, 360, 20, PALETTE.text, 'center', FONT_HUD);
    strokeText(`GRADE ${state.grade}`, FIELD.width / 2, 420, 48, PALETTE.sun, 'rgba(60,30,10,0.9)', 4, 'center', FONT_DISPLAY, 'bold');
    text('Enter or R to fly again', FIELD.width / 2, 500, 16, PALETTE.muted, 'center', FONT_HUD);
  }

  function drawCrashed() {
    context.fillStyle = 'rgba(20,4,4,0.55)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    strokeText('THE DARK CAUGHT YOU', FIELD.width / 2, 230, 50, PALETTE.danger, 'rgba(40,6,6,0.9)', 5, 'center', FONT_DISPLAY, 'bold');
    text('The canyon took the last plane out.', FIELD.width / 2, 280, 18, PALETTE.hud, 'center', FONT_HUD);
    text('Enter or R to try again', FIELD.width / 2, 340, 16, PALETTE.muted, 'center', FONT_HUD);
  }

  function drawDark(state) {
    context.fillStyle = 'rgba(2,1,6,0.72)';
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    strokeText('THE DARK CAUGHT YOU', FIELD.width / 2, 230, 50, PALETTE.danger, 'rgba(40,6,6,0.9)', 5, 'center', FONT_DISPLAY, 'bold');
    text('The sun fell before the mail did.', FIELD.width / 2, 280, 18, PALETTE.hud, 'center', FONT_HUD);
    text('Enter or R to try again', FIELD.width / 2, 340, 16, PALETTE.muted, 'center', FONT_HUD);
  }

  function draw(state, screen, floaters) {
    frameCount += 1;
    const time = frameCount / 60;
    const light = lightFraction(state);
    const plane = state.plane;

    context.save();
    context.fillStyle = '#02010a';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    context.beginPath();
    context.rect(0, 0, FIELD.width, FIELD.height);
    context.clip();

    const shakeX = state.shakeTime > 0 ? (Math.random() - 0.5) * state.shakeMag : 0;
    const shakeY = state.shakeTime > 0 ? (Math.random() - 0.5) * state.shakeMag : 0;

    drawSky(light);
    drawSun(light, time);
    drawTerrain(state, light);
    drawHouses(state, plane.lateral, plane.altitude, light);
    drawBirds(state, plane.lateral, plane.altitude);

    if (state.phase === 1 || state.phase === 2) drawRunway(state, plane.lateral, plane.altitude);

    const next = nextRing(state);
    for (const t of state.towers) {
      if (!t.active) continue;
      drawTower(t, t.depth - state.distance, plane.lateral, plane.altitude, time);
    }
    for (const r of state.rings) {
      if (!r.active || r.passed) continue;
      drawRing({ ...r, depth: r.depth - state.distance }, plane.lateral, plane.altitude, r === next, time);
    }

    drawParticles(state, plane.lateral, plane.altitude);
    const planeSizeScale = screen === SCREEN_TITLE ? 2.55 : screen === SCREEN_DELIVERED ? 1.8 : 1;
    drawPlane(state, shakeX, shakeY, planeSizeScale);
    if (floaters) drawFloaters(floaters);

    if (screen === SCREEN_TITLE) drawTitle(state, time);
    else if (screen === SCREEN_PLAY) drawHud(state);
    else if (screen === SCREEN_PAUSED) {
      drawHud(state);
      drawPaused();
    } else if (screen === SCREEN_DELIVERED) drawDelivered(state);
    else if (screen === SCREEN_CRASHED) drawCrashed();
    else if (screen === SCREEN_DARK) drawDark(state);

    context.restore();
  }

  return { resize, draw };
}
