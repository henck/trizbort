import { RoomShape } from '../enums'
import { Map, Model, Room, Connector } from '../models'
import { connectorPolyline } from './ConnectorGeometry'

//
// Map validation: finds things on a map that are probably mistakes.
// - Rooms that overlap.
// - Rooms without any connectors (on a map of more than one room).
// - Connectors that pass behind a room. On the map, such a connector looks
//   as if it connects to that room. A connector may also run back through a
//   room it is docked to (e.g. leaving a room's south side for a room to the
//   north).
//
// Validation mode in the Editor tints the rooms and connectors found here
// red, and lists the problems.
//

export interface ValidationIssue {
  text: string;
  model: Model;   // Selected and centered on when the issue is clicked.
}

export class ValidationResult {
  rooms = new Set<Room>();            // Rooms drawn with a red tint
  connectors = new Set<Connector>();  // Connectors drawn in red
  issues: ValidationIssue[] = [];
}

// A connector must pass this far inside a room's shape to count as passing
// behind it, so that a line that only grazes a room is not flagged.
const INSET = 3;
// Distance between the points tested along a connector.
const SAMPLE_STEP = 2;

function roomName(room: Room): string {
  const name = (room.name ?? '').trim();
  return name ? `"${name}"` : '(unnamed room)';
}

function connectorName(conn: Connector): string {
  const name = (conn.name ?? '').trim();
  if(name) return `"${name}"`;
  const start = conn.dockStart ? roomName(conn.dockStart) : '(loose end)';
  const end = conn.dockEnd ? roomName(conn.dockEnd) : '(loose end)';
  return `${start} – ${end}`;
}

//
// Is (x, y) at least INSET inside the room's shape?
//
function isInsideRoom(room: Room, x: number, y: number): boolean {
  const w = room.width, h = room.height;
  // Shapes are symmetric: fold the point into the top-left quarter.
  let px = x - room.x, py = y - room.y;
  if(px < 0 || py < 0 || px > w || py > h) return false;
  px = Math.min(px, w - px);
  py = Math.min(py, h - py);
  if(px <= INSET || py <= INSET) return false;

  switch(room.shape) {
    case RoomShape.Ellipse: {
      const rx = w / 2 - INSET, ry = h / 2 - INSET;
      if(rx <= 0 || ry <= 0) return false;
      const dx = (px - w / 2) / rx, dy = (py - h / 2) / ry;
      return dx * dx + dy * dy < 1;
    }
    case RoomShape.Octagon: {
      // The corner is cut by a line from (0, h/4) to (w/4, 0).
      const a = w / 4, b = h / 4;
      return (px * b + py * a - a * b) / Math.hypot(a, b) > INSET;
    }
    default:
      return true;
  }
}

//
// Does the polyline pass through the room (more than INSET deep)?
//
function passesThrough(pts: { x: number, y: number }[], room: Room): boolean {
  for(let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    // Skip segments that are nowhere near the room.
    if(Math.max(a.x, b.x) < room.x || Math.min(a.x, b.x) > room.x + room.width) continue;
    if(Math.max(a.y, b.y) < room.y || Math.min(a.y, b.y) > room.y + room.height) continue;
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / SAMPLE_STEP));
    for(let s = 0; s <= steps; s++) {
      const t = s / steps;
      if(isInsideRoom(room, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return true;
    }
  }
  return false;
}

export function validateMap(map: Map): ValidationResult {
  const result = new ValidationResult();
  const rooms = map.rooms;
  const connectors = map.elements.filter((e) => e instanceof Connector) as Connector[];

  // Overlapping rooms:
  for(let i = 0; i < rooms.length; i++) {
    const a = rooms[i];
    for(let j = i + 1; j < rooms.length; j++) {
      const b = rooms[j];
      if(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) {
        result.rooms.add(a);
        result.rooms.add(b);
        result.issues.push({ text: `Rooms ${roomName(a)} and ${roomName(b)} overlap`, model: a });
      }
    }
  }

  // Rooms without connectors:
  if(rooms.length > 1) {
    const connected = new Set<Room>();
    connectors.forEach((c) => {
      if(c.dockStart) connected.add(c.dockStart);
      if(c.dockEnd) connected.add(c.dockEnd);
    });
    rooms.forEach((room) => {
      if(!connected.has(room)) {
        result.rooms.add(room);
        result.issues.push({ text: `Room ${roomName(room)} has no connections`, model: room });
      }
    });
  }

  // Connectors passing behind rooms:
  connectors.forEach((conn) => {
    const pts = connectorPolyline(conn);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for(const p of pts) {
      if(p.x < minX) minX = p.x;
      if(p.x > maxX) maxX = p.x;
      if(p.y < minY) minY = p.y;
      if(p.y > maxY) maxY = p.y;
    }
    rooms.forEach((room) => {
      // Skip rooms nowhere near the connector.
      if(maxX < room.x || minX > room.x + room.width || maxY < room.y || minY > room.y + room.height) return;
      // For a room the connector is docked to, leave out the stalk that
      // leaves the room (pts[0] and the last point lie on its edge).
      let from = 0, to = pts.length;
      if(room == conn.dockStart) from = 1;
      if(room == conn.dockEnd) to = pts.length - 1;
      if(passesThrough(pts.slice(from, to), room)) {
        result.connectors.add(conn);
        result.rooms.add(room);
        result.issues.push({ text: `Connector ${connectorName(conn)} passes behind ${roomName(room)}`, model: conn });
      }
    });
  });

  return result;
}
