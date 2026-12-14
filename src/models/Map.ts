import { Model, Room, MapSettings, Connector, Block, Note, Region, RegionStyle } from './'

export class Map {
  title: string;
  author: string;
  description: string;
  elements: Model[];
  startRoom: Room;
  settings: MapSettings;
  regions: Region[];

  constructor() {
    this.settings = new MapSettings();
    this.title = "";
    this.author = "";
    this.description = "";
    this.elements = new Array();
    this.startRoom = null;
    this.regions = [];
  }

  clone(from: Map) {
    Object.assign(this, from);
  }

  clear() {
    this.elements.length = 0;
  }

  add(element: Model) {
    this.elements.push(element);
    element.map = this;
  }

  remove(element: Model) {
    if(element == this.startRoom) this.startRoom = null;
    this.elements.splice(this.elements.indexOf(element), 1);
  }

  findById(id: number, type: any) {
    for(let i = 0; i < this.elements.length; i++) {
      if(this.elements[i] instanceof type && this.elements[i].id == id) return this.elements[i];
    }
    return undefined;
  }

  setStartRoom(room: Room) {
    this.startRoom = room;
  }

  bringToFront(model: Model) {
    let idx = this.elements.indexOf(model);
    this.elements.splice(idx, 1);
    this.elements.push(model);
  }

  bringForward(model: Model) {
    let idx = this.elements.indexOf(model);
    if(idx >= this.elements.length) return;
    this.elements.splice(idx, 1);
    this.elements.splice(idx + 1, 0, model);
  }

  sendBackward(model: Model) {
    let idx = this.elements.indexOf(model);
    if(idx <= 0) return;
    this.elements.splice(idx, 1);
    this.elements.splice(idx - 1, 0, model);    
  }

  sendToBack(model: Model) {
    let idx = this.elements.indexOf(model);
    this.elements.splice(idx, 1);
    this.elements.unshift(model);  
  }

  isBackward(src: Model, dst: Model): boolean {
    let iSrc: number;
    let iDst: number;

    if((src instanceof Block) && (dst instanceof Connector)) return true;
    if((src instanceof Block) && ((dst instanceof Room) || (dst instanceof Note))) return true;
    if(((src instanceof Room) || (src instanceof Note)) && (dst instanceof Connector)) return true;

    iSrc = this.elements.indexOf(src);
    iDst = this.elements.indexOf(dst);

    if((iSrc < iDst) && (src instanceof Block) && (dst instanceof Block)) return true;
    if((iSrc < iDst) && ((src instanceof Room) || (src instanceof Note)) && ((dst instanceof Room) || (dst instanceof Note))) return true;
    if((iSrc < iDst) && (src instanceof Connector) && (dst instanceof Connector)) return true;

    return false;
  }

  //
  // Regions
  //
  findRegion(id: string): Region {
    if(!id) return undefined;
    return this.regions.find((region) => region.id == id);
  }

  addRegion(name: string, style: RegionStyle = {}): Region {
    let id: string;
    do {
      id = 'r' + Math.random().toString(36).slice(2, 10);
    } while(this.findRegion(id));
    const region: Region = { id, name, ...style };
    this.regions.push(region);
    return region;
  }

  // Remove a region; its rooms are no longer in any region.
  removeRegion(id: string) {
    this.regions = this.regions.filter((region) => region.id != id);
    this.rooms.forEach((room) => { if(room.region == id) room.region = undefined; });
  }

  //
  // List of rooms on the map.
  //
  get rooms(): Array<Room> {
    return this.elements.filter((elem) => { return elem instanceof Room; }) as Array<Room>;
  }
}