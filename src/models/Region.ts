import { LineStyle, RoomShape } from '../enums';

//
// The style properties a region can set for its rooms. Each is optional:
// what a region leaves unset comes from the map's render settings.
//
export interface RegionStyle {
  fillColor?: string;
  borderColor?: string;
  nameColor?: string;
  subtitleColor?: string;
  lineStyle?: LineStyle;
  lineWidth?: number;
  shape?: RoomShape;
  rounding?: number;
}

//
// A region groups rooms on a map and gives them a style. For each style
// property, a room uses its own value if it has one, else its region's,
// else the map default (see Room). Regions are plain records, stored in
// Map.regions; a room refers to its region by id (Room.region).
//
export interface Region extends RegionStyle {
  id: string;
  name: string;
}
