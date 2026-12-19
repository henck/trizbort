import { Map, Room, Connector, Region } from '../models'
import { Direction, LineStyle, RoomShape } from '../enums'

export class MapXMLLoader {

  private static getAttr(node: Element, name: string, defaultValue: any, transform?: (s: string) => any) {
    // Get attribute.
    let attr = node.getAttribute(name);
    // If attribute does not exist or is empty, return the default value.
    if(!attr) return defaultValue;
    // Transform the attribute if a transform function was given.
    if(transform) attr = transform(attr);
    // Return the attribute's value.
    return attr;
  }

  private static getContent(node: Element, path: string, defaultValue: any, transform?: (s: string) => any) {
    // Find the node using the path:
    let subnode = node.querySelector(path);
    // If the node does not exist, return the default value.
    if(!subnode) return defaultValue;
    // Get the node's text value
    let value = subnode.textContent;
    // Transform the value if a transform function was given.
    if(transform) value = transform(value);
    // Return the (transformed) value:
    return value;
  }

  // Regions of the map being loaded, by lowercase name. NoRegion is not
  // included: its colors become the map's default room colors instead.
  private static regions: globalThis.Map<string, Region> = new globalThis.Map();
  // Files before 1.5.8.3 wrote white for "no room color of its own".
  private static whiteMeansUnset = false;

  // A color from a .trizbort file (#RRGGBB or a named color, which CSS
  // shares with .NET), or null if it is empty or not a valid color.
  private static color(value: string): string {
    if(!value) return null;
    value = value.trim();
    if(value === '') return null;
    if(typeof CSS !== 'undefined' && CSS.supports && !CSS.supports('color', value)) return null;
    return value;
  }

  // A room's own color attribute, or null if it has none.
  private static roomColor(node: Element, name: string): string {
    const value = this.color(node.getAttribute(name));
    if(value && this.whiteMeansUnset && /^#?fff(fff)?$|^white$/i.test(value)) return null;
    return value;
  }

  // Read <settings><regions>: <Region1 Name="Region1" TextColor="MidnightBlue">Lime</Region1>.
  // The element name has spaces replaced by "____"; the Name attribute holds
  // the real name. Each region becomes a map region with its fill color and
  // its text color as name color. NoRegion's colors become the map's default
  // room fill and name colors.
  private static loadRegions(map: Map, trizbort: Element) {
    this.regions = new globalThis.Map();
    const regionsNode = trizbort.querySelector('settings regions');
    if(!regionsNode) return;
    for(let i = 0; i < regionsNode.children.length; i++) {
      const node = regionsNode.children[i];
      const name = node.getAttribute('Name') || node.getAttribute('name') || node.nodeName.replace(/____/g, ' ');
      const fill = this.color(node.textContent);
      const text = this.color(node.getAttribute('TextColor') || node.getAttribute('textColor'));
      if(name.toLowerCase() === 'noregion') {
        if(fill) map.settings.room.fillColor = fill;
        if(text) map.settings.room.nameColor = text;
      } else {
        this.regions.set(name.toLowerCase(), map.addRegion(name, { fillColor: fill, nameColor: text }));
      }
    }
  }

  // Is version a (dotted) version before minimum?
  private static versionBefore(version: string, minimum: string): boolean {
    const a = (version || '').split('.').map((n) => parseInt(n) || 0);
    const b = minimum.split('.').map((n) => parseInt(n) || 0);
    for(let i = 0; i < Math.max(a.length, b.length); i++) {
      if((a[i] || 0) != (b[i] || 0)) return (a[i] || 0) < (b[i] || 0);
    }
    return false;
  }

  private static loadRoom(map: Map, node: Element) {
    /* let r = new Room();
    XmlMap.load(r, node);
    console.log("xml loaded", r); */

    let room = new Room(map.settings);
    map.add(room);
    room.id = this.getAttr(node, 'id', 0, parseInt);
    room.x = this.getAttr(node, 'x', 0, parseFloat);
    room.y = this.getAttr(node, 'y', 0, parseFloat);
    room.name = this.getAttr(node, 'name', '');
    room.subtitle = this.getAttr(node, 'subtitle', '');
    room.description = this.getAttr(node, 'description', '');
    room.width = this.getAttr(node, 'w', map.settings.room.width, parseFloat);
    room.height = this.getAttr(node, 'h', map.settings.room.height, parseFloat);
    // Only a border style the file sets is the room's own; otherwise the
    // room follows its region and the render settings.
    if(node.getAttribute('borderstyle')) room.lineStyle = LineStyle.fromString(node.getAttribute('borderstyle'));
    room.dark = this.getAttr(node, 'isDark', false, (s:string) => { return s == 'yes'; });
    room.endroom = this.getAttr(node, 'isEndRoom', false, (s:string) => { return s == 'yes'; });
    // The room's region (desktop Trizbort compares names case-insensitively).
    // A room's own color (if set) wins over its region's fill color; unset
    // colors are left unset, so the room follows its region and the render
    // settings.
    const region = this.regions.get((node.getAttribute('region') || '').toLowerCase());
    if(region) room.region = region.id;
    const fill = this.roomColor(node, 'roomFill');
    const name = this.roomColor(node, 'roomLargeText');
    const border = this.roomColor(node, 'roomBorder');
    const subtitle = this.roomColor(node, 'roomSubtitleColor');
    if(fill) room.fillColor = fill;
    if(name) room.nameColor = name;
    if(border) room.borderColor = border;
    if(subtitle) room.subtitleColor = subtitle;
    room.rounding = this.getAttr(node, 'cornerTopLeft', map.settings.room.rounding, parseInt);

    // Room shapes:
    if(node.getAttribute('ellipse') == 'yes') room.shape = RoomShape.Ellipse;
    if(node.getAttribute('octagonal') == 'yes') room.shape = RoomShape.Octagon;
  }

  private static loadConnector(map: Map, node: Element) {
    let connector = new Connector(map.settings);
    map.add(connector);
    connector.id = this.getAttr(node, 'id', 0, parseInt)
    connector.name = this.getAttr(node, 'name', '');
    // Trizbort seems to support only solid and dotted (called "dashed") lines.
    connector.lineStyle = this.getAttr(node, 'style', map.settings.connector.lineStyle, (s:string) => { return s == 'dashed' ? LineStyle.Dash : LineStyle.Solid; });

    // The line's vertices are <dock> (on a room's port) and <point> (loose)
    // children, in the order of their index attributes (as desktop Trizbort
    // reads them). The first is the start, the last the end, and any in
    // between are bends.
    const vertexNodes = Array.from(node.children)
      .filter((child) => child.nodeName == 'dock' || child.nodeName == 'point')
      .map((child, order) => ({ child, order, index: parseInt(child.getAttribute('index')) }))
      .sort((a, b) => (isNaN(a.index) || isNaN(b.index) || a.index == b.index) ? a.order - b.order : a.index - b.index)
      .map((v) => v.child);

    vertexNodes.forEach((childNode, i) => {
      const isStart = i == 0;
      const isEnd = i == vertexNodes.length - 1 && i > 0;
      if(childNode.nodeName == 'dock') {
        let room = map.findById(parseInt(childNode.getAttribute('id')), Room) as Room;
        let dir = Direction.fromString(childNode.getAttribute('port'));
        if(isStart) {
          connector.dockStart = room;
          connector.startDir = dir;
        } else if(isEnd) {
          connector.dockEnd = room;
          connector.endDir = dir;
        } else if(room) {
          // A bend docked to a room: put it on that room's port.
          const pos = room.directionToPos(dir, false);
          connector.addVertex(connector.vertices.length, pos.x, pos.y);
        }
      } else {
        let x = parseFloat(childNode.getAttribute('x'));
        let y = parseFloat(childNode.getAttribute('y'));
        if(isStart) {
          connector.startX = x;
          connector.startY = y;
        } else if(isEnd) {
          connector.endX = x;
          connector.endY = y;
        } else {
          connector.addVertex(connector.vertices.length, x, y);
        }
      }
    });
  }

  static load(text: string): Map {
    // Parse XML to Document.
    let xml: Document = new DOMParser().parseFromString(text, 'text/xml');

    // Create an empty map.
    let map: Map = new Map();
    let mapNode = xml.querySelector('map');
    let trizbort = xml.querySelector('trizbort');

    // Process map
    map.title = this.getContent(trizbort, 'info title', '');
    map.author = this.getContent(trizbort, 'info author', '');
    map.description = this.getContent(trizbort, 'info description', '');
    map.settings.grid.visible = this.getContent(trizbort, 'settings grid visible', map.settings.grid.visible, (s: string) => { return s == 'yes' });
    map.settings.grid.origin = this.getContent(trizbort, 'settings grid showOrigin', map.settings.grid.origin, (s: string) => { return s == 'yes' });
    map.settings.grid.snap = this.getContent(trizbort, 'settings grid snapTo', map.settings.grid.snap, (s: string) => { return s == 'yes' });
    map.settings.grid.size = this.getContent(trizbort, 'settings grid size', map.settings.grid.size, parseInt);

    map.settings.grid.background = this.getContent(trizbort, 'settings colors canvas', map.settings.grid.background);
    map.settings.grid.color = this.getContent(trizbort, 'settings colors grid', map.settings.grid.color);
    // Older files (before regions) have global fill and room name colors.
    map.settings.room.fillColor = this.getContent(trizbort, 'settings colors fill', map.settings.room.fillColor);
    map.settings.room.nameColor = this.getContent(trizbort, 'settings colors largeText', map.settings.room.nameColor);
    map.settings.room.borderColor = this.getContent(trizbort, 'settings colors border', map.settings.room.borderColor);
    map.settings.room.subtitleColor = this.getContent(trizbort, 'settings colors subTitle', map.settings.room.subtitleColor);
    map.settings.room.startRoomColor = this.getContent(trizbort, 'settings colors startRoom', map.settings.room.startRoomColor);
    map.settings.room.endRoomColor = this.getContent(trizbort, 'settings colors endRoom', map.settings.room.endRoomColor);
    map.settings.room.shape = this.getContent(trizbort, 'settings rooms defaultRoomShape', map.settings.room.shape, (s: string) => { let x = parseInt(s); if(x > 0) x--; return x; });

    map.settings.connector.color = this.getContent(trizbort, 'settings colors line', map.settings.connector.color);
    map.settings.connector.lineWidth = this.getContent(trizbort, 'settings lines width', map.settings.connector.lineWidth, parseInt);
    map.settings.connector.stalk = this.getContent(trizbort, 'settings rooms connectionStalkLength', map.settings.connector.stalk, parseInt);

    // Regions (and the version quirk) must be known before rooms are loaded.
    this.whiteMeansUnset = this.versionBefore(trizbort.getAttribute('version'), '1.5.8.3');
    this.loadRegions(map, trizbort);

    // Process rooms.
    let roomNodes = mapNode.querySelectorAll("room");
    for(let i = 0; i < roomNodes.length; i++) {
      this.loadRoom(map, roomNodes[i]);
    }

    // Process connectors.
    let connectorNodes = mapNode.querySelectorAll("line");
    for(let i = 0; i < connectorNodes.length; i++) {
      this.loadConnector(map, connectorNodes[i]);
    }

    return map;
  }    
}
