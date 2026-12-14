//
// A region groups rooms on a map. Rooms in a region are filled with the
// region's color, unless they have a fill color of their own.
// Regions are plain records, stored in Map.regions; a room refers to its
// region by id (Room.region), so renaming a region needs no other changes.
//
export interface Region {
  id: string;
  name: string;
  color: string;
}
