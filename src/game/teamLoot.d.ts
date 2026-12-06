export interface MutableLootState {
  state: "world" | "carried" | "secured";
  carrierId?: string;
  x: number;
  y: number;
}

export function claimLoot(item: MutableLootState, carrierId?: string): boolean;
export function dropLoot(item: MutableLootState, carrierId: string | undefined, x: number, y: number): boolean;
export function secureLoot(item: MutableLootState, carrierId?: string): boolean;
