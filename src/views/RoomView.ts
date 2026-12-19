import { App } from '../App'
import { BoxView } from './BoxView'
import { Room, Obj } from '../models'
import { LineStyle, Values } from '../enums'
import { IScreen, TextBaseline, TextAlign } from '../drawing/IScreen'

export class RoomView extends BoxView {
  static SUBTITLE_SIZE_FACTOR = 0.8;
  // Objects use the same size as connector labels (ConnectorView.LABEL_FONT_FACTOR).
  static OBJECT_FONT_FACTOR = 0.7;

  room: Room;

  constructor(room: Room) {
    super(room);
    this.room = room;
  }

  getModel() {
    return this.room;
  }

  get movingSelectable(): boolean {
    return true;
  }

  draw(canvas: IScreen, hover: boolean) {

    // Translate to room's coordinates, so we can offset everything from (0,0).
    canvas
      .save()
      .translate(this.room.x, this.room.y)
      .seed(this.room.id);

    this.makeShape(canvas, true);
    
    // Nearly transparent background (for selection purposes):
    canvas
      .fillStyle(Values.COLOR_TRANSPARENT)
      .fill();

    // Selection glow
    if(this.selected) {
      canvas
        .fillStyle(Values.COLOR_SELECTED_GLOW)
        .fill();
    }

    // Start room glow
    if(this.room.isStartRoom()) {
      canvas 
        .fillStyle(Values.COLOR_STARTROOM)
        .fill();
    }

    // End room glow
    if(this.room.endroom) {
      canvas
        .fillStyle(Values.COLOR_ENDROOM)
        .fill();
    }

    // Room fill
    this.makeShape(canvas, false);
    canvas
      .fillStyle(this.room.fillColor)
      .fill();

    // Darkness stripe
    canvas.save(); // before clip
    canvas.clip();
    // Path from makeShape above survives clip(), no need to recreate
    if(this.room.dark) {
      // A triangle in the top-right corner. Its sides are darknessSize % of
      // the room's shorter side, so it stays in proportion on tall rooms.
      // (SvgExporter draws it the same way.)
      let stripe = Math.min(this.room.width, this.room.height) * this.room.map.settings.room.darknessSize / 100;
      canvas
        .fillStyle(this.room.map.settings.room.darkColor)
        .beginPath()
        .moveTo(this.room.width, 0)
        .lineTo(this.room.width - stripe, 0)
        .lineTo(this.room.width, stripe)
        .fill();
    }

    canvas.restore(); // remove clip

    // Validation mode: tint rooms with problems red.
    const invalid = App.validation?.rooms.has(this.room);
    if(invalid) {
      this.makeShape(canvas, false);
      canvas
        .fillStyle(Values.COLOR_INVALID_FILL)
        .fill();
    }

    // Room border
    if(this.room.lineStyle != LineStyle.None) {
      // Only recreate shape if darkness drawing destroyed the path
      if(this.room.dark) {
        this.makeShape(canvas, false);
      }
      canvas
        .strokeStyle(invalid ? Values.COLOR_INVALID : this.room.borderColor)
        .lineWidth(this.room.lineWidth)
        .lineDash(this.room.lineStyle)
        .stroke();
    }
    
    // Room name
    canvas
      .fillStyle(this.room.nameColor)
      .drawText(0, 0, this.room.width, this.room.height, 
        App.map.settings.basic.fontSize, 
        App.map.settings.basic.fontFamily, this.room.name);
    
    // Room subtitle
    if(this.room.subtitle) {
      canvas
        .fillStyle(this.room.subtitleColor)
        .drawTextBottom(0, 0, this.room.width, this.room.height - 5, 
          App.map.settings.basic.fontSize * RoomView.SUBTITLE_SIZE_FACTOR, 
          App.map.settings.basic.fontFamily, this.room.subtitle);
    }

    // Objects in room
    let x = this.room.width * 0.8;
    let y = this.room.height + 14;  // first line's center, below the room (SvgExporter.objectLines too)
    canvas.fillStyle(this.room.nameColor)
    this.drawObjects(canvas, x, y, this.room.objects);

    canvas.restore();
  }

  drawObjects(canvas: IScreen, x: number, y: number, objList: Array<Obj>): number {
    objList.forEach((obj) => {
      canvas.fillTextMarkdown(obj.name, x, y,
        App.map.settings.basic.fontSize * RoomView.OBJECT_FONT_FACTOR,
        App.map.settings.basic.fontFamily);
      y += 14;
      y = this.drawObjects(canvas, x + 10, y, obj.content);
    });

    return y;
  }

  drawSimple(canvas: IScreen, hover: boolean) {

    // Translate to room's coordinates, so we can offset everything from (0,0).
    canvas
      .save()
      .translate(this.room.x, this.room.y)
      .seed(this.room.id);

    this.makeShape(canvas, true);
    
    // Nearly transparent background (for selection purposes):
    canvas
      .fillStyle(Values.COLOR_TRANSPARENT)
      .fill();  

    canvas.restore();
  }

  drawHandles(canvas: IScreen, mouseX: number, mouseY: number, selectionSize: number, hover: boolean) {  
    this.drawResizeHandles(canvas, mouseX, mouseY, selectionSize, hover);
    this.drawConnectorHandles(canvas, mouseX, mouseY, selectionSize, hover);
  }
}