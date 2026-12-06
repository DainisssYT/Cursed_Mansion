export interface RoomDefinition {
  readonly id: string;
  readonly name: string;
  readonly wing: string;
  readonly column: number;
  readonly row: number;
}

export const ROOMS: readonly RoomDefinition[];
