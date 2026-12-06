function ownsCarriedItem(item, carrierId) {
  if (!item || item.state !== "carried") return false;
  return carrierId === undefined
    ? item.carrierId === undefined
    : item.carrierId === carrierId;
}

export function claimLoot(item, carrierId) {
  if (!item || item.state !== "world") return false;
  if (carrierId !== undefined && (typeof carrierId !== "string" || carrierId.length === 0)) return false;
  item.state = "carried";
  item.carrierId = carrierId;
  return true;
}

export function dropLoot(item, carrierId, x, y) {
  if (!ownsCarriedItem(item, carrierId)) return false;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  item.x = x;
  item.y = y;
  item.state = "world";
  item.carrierId = undefined;
  return true;
}

export function secureLoot(item, carrierId) {
  if (!ownsCarriedItem(item, carrierId)) return false;
  item.state = "secured";
  item.carrierId = undefined;
  return true;
}
