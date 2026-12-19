import { Direction } from '../enums'
import { Map, Room, Connector } from '../models'

//
// Geometry of connectors as drawn, used to find where connectors cross, so
// that the connector further back can be drawn with a gap at each crossing.
//
// A connector's path is flattened into a polyline: the stalks of docked ends,
// with the straight line or curve between them. This follows the geometry in
// ConnectorView.draw (hand-drawn wobble aside, which the gap easily covers).
//

interface Pt { x: number, y: number }

// Segments per curve when a curve is flattened.
const CURVE_STEPS = 24;

// The end of a docked connector's stalk, away from the room.
function stalkEnd(room: Room, dir: Direction, stalk: number): Pt {
  const r = room.directionToPos(dir, true);
  const v = Direction.toCardinalVector(dir);
  return { x: r.x + v.x * stalk, y: r.y + v.y * stalk };
}

//
// The connector's path as a polyline, from start to end.
//
export function connectorPolyline(conn: Connector): Pt[] {
  const stalk = conn.stalk;
  const pts: Pt[] = [];
  let start: Pt = { x: conn.startX, y: conn.startY };
  let end: Pt = { x: conn.endX, y: conn.endY };
  if(conn.dockStart) {
    pts.push(conn.dockStart.directionToPos(conn.startDir, false));
    start = stalkEnd(conn.dockStart, conn.startDir, stalk);
  }
  if(conn.dockEnd) end = stalkEnd(conn.dockEnd, conn.endDir, stalk);
  pts.push(start);

  // Bends: straight lines from start to bend(s) to end.
  if(conn.hasVertices()) {
    conn.vertices.forEach((v) => pts.push({ x: v.x, y: v.y }));
    pts.push(end);
  }
  else if(conn.isCurve && (conn.dockStart || conn.dockEnd)) {
    const dist = Math.hypot(end.x - start.x, end.y - start.y) * conn.curveStrength;
    if(conn.dockStart && conn.dockEnd) {
      const v1 = Direction.toCardinalVector(conn.startDir), v2 = Direction.toCardinalVector(conn.endDir);
      const c1x = start.x + v1.x * dist, c1y = start.y + v1.y * dist;
      const c2x = end.x + v2.x * dist, c2y = end.y + v2.y * dist;
      for(let i = 1; i <= CURVE_STEPS; i++) {
        const t = i / CURVE_STEPS, u = 1 - t;
        pts.push({
          x: u*u*u*start.x + 3*u*u*t*c1x + 3*u*t*t*c2x + t*t*t*end.x,
          y: u*u*u*start.y + 3*u*u*t*c1y + 3*u*t*t*c2y + t*t*t*end.y
        });
      }
    } else {
      const v = Direction.toCardinalVector(conn.dockStart ? conn.startDir : conn.endDir);
      const from = conn.dockStart ? start : end;
      const cx = from.x + v.x * dist, cy = from.y + v.y * dist;
      for(let i = 1; i <= CURVE_STEPS; i++) {
        const t = i / CURVE_STEPS, u = 1 - t;
        pts.push({ x: u*u*start.x + 2*u*t*cx + t*t*end.x, y: u*u*start.y + 2*u*t*cy + t*t*end.y });
      }
    }
  } else {
    pts.push(end);
  }

  if(conn.dockEnd) pts.push(conn.dockEnd.directionToPos(conn.endDir, false));
  return pts;
}

//
// The part of a connector with bends between its stalks: from the start
// (the end of the start stalk, or the loose start) through the bends to the
// end. Arrows, labels and the name are placed along it.
//
export function connectorMiddle(conn: Connector): Pt[] {
  const start = conn.dockStart ? stalkEnd(conn.dockStart, conn.startDir, conn.stalk) : { x: conn.startX, y: conn.startY };
  const end = conn.dockEnd ? stalkEnd(conn.dockEnd, conn.endDir, conn.stalk) : { x: conn.endX, y: conn.endY };
  return [start, ...conn.vertices.map((v) => ({ x: v.x, y: v.y })), end];
}

//
// The point at fraction t (0-1) of a polyline's length, with the angle of
// the line there.
//
export function pointAlong(pts: Pt[], t: number): { x: number, y: number, a: number } {
  let total = 0;
  for(let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i-1].x, pts[i].y - pts[i-1].y);
  let dist = total * t;
  for(let i = 1; i < pts.length; i++) {
    const a = pts[i-1], b = pts[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if(len == 0) continue;
    if(dist <= len || i == pts.length - 1) {
      const f = Math.min(1, dist / len);
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, a: Math.atan2(b.y - a.y, b.x - a.x) };
    }
    dist -= len;
  }
  const p = pts[0];
  return { x: p.x, y: p.y, a: 0 };
}

//
// Where a new bend at (x, y) belongs: the index among the connector's bends
// of the part of the line nearest to (x, y).
//
export function vertexInsertIndex(conn: Connector, x: number, y: number): number {
  const pts = connectorMiddle(conn);
  let best = 0, bestDist = Infinity;
  for(let i = 1; i < pts.length; i++) {
    const d = distanceToSegment(x, y, pts[i-1], pts[i]);
    if(d < bestDist) { bestDist = d; best = i - 1; }
  }
  return best;
}

function distanceToSegment(x: number, y: number, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 == 0 ? 0 : Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
  return Math.hypot(x - (a.x + dx * t), y - (a.y + dy * t));
}

function bounds(pts: Pt[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for(const p of pts) {
    if(p.x < minX) minX = p.x;
    if(p.x > maxX) maxX = p.x;
    if(p.y < minY) minY = p.y;
    if(p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

// Where segments a-b and c-d cross (parallel segments never do).
function segmentCrossing(a: Pt, b: Pt, c: Pt, d: Pt): Pt | undefined {
  const rx = b.x - a.x, ry = b.y - a.y, sx = d.x - c.x, sy = d.y - c.y;
  const denom = rx * sy - ry * sx;
  if(Math.abs(denom) < 1e-9) return undefined; // parallel
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / denom;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / denom;
  // Half-open, so a crossing exactly on a joint is found once, not missed.
  if(t < 0 || t >= 1 || u < 0 || u >= 1) return undefined;
  return { x: a.x + t * rx, y: a.y + t * ry };
}

//
// The gap radius for crossings, or 0 if the map does not interrupt crossing
// connectors.
//
export function crossingGapRadius(map: Map): number {
  const s = map.settings.connector;
  return s.crossingGaps ? s.crossingGapSize : 0;
}

//
// The points (with gap radius) where connector `conn` is crossed by connectors in front of it.
// Crossings close to either connector's ends are left out: connectors that
// leave a room through the same exit should not nibble at each other.
//
export interface Crossing { x: number, y: number, r: number }

export function connectorCrossings(map: Map, conn: Connector): Crossing[] {
  const radius = crossingGapRadius(map);
  if(!radius) return [];
  const own = connectorPolyline(conn);
  if(own.length < 2) return [];
  const ob = bounds(own);
  const near = (p: Pt, q: Pt, r: number) => (p.x - q.x) ** 2 + (p.y - q.y) ** 2 < r * r;

  const result: Crossing[] = [];
  for(const other of map.elements) {
    if(other === conn || !(other instanceof Connector)) continue;
    if(!map.isBackward(conn, other)) continue;
    const pts = connectorPolyline(other);
    if(pts.length < 2) continue;
    const b = bounds(pts);
    if(b.maxX < ob.minX || b.minX > ob.maxX || b.maxY < ob.minY || b.minY > ob.maxY) continue;
    // The gap is the gap size either side of the front connector's line.
    const r = radius + other.lineWidth / 2;
    // Stay clear of the ends by a gap and a little more.
    const margin = r + 2;
    const ends = [own[0], own[own.length - 1], pts[0], pts[pts.length - 1]];
    for(let i = 1; i < own.length; i++) {
      for(let j = 1; j < pts.length; j++) {
        const p = segmentCrossing(own[i - 1], own[i], pts[j - 1], pts[j]);
        if(!p) continue;
        if(ends.some(e => near(p, e, margin))) continue;
        // One crossing may show up twice where it falls on a joint.
        if(result.some(q => near(p, q, 1))) continue;
        result.push({ x: p.x, y: p.y, r });
      }
    }
  }
  return result;
}

//
// The polyline's bounding box, for clearing the area the connector now covers.
//
export function connectorBounds(conn: Connector) {
  return bounds(connectorPolyline(conn));
}
