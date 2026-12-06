import type { InspectedMapTags, MapNetgameFlag, MapSpawnPoint } from "./schema";

function readAscii(view: DataView, offset: number, maxLen: number): string {
  const bytes: number[] = [];
  for (let i = 0; i < maxLen && offset + i < view.byteLength; i++) {
    const b = view.getUint8(offset + i);
    if (b === 0) break;
    if (b >= 32 && b < 127) bytes.push(b);
  }
  return String.fromCharCode(...bytes);
}

function readTag4(view: DataView, offset: number): string {
  if (offset + 4 > view.byteLength) return "";
  const b0 = view.getUint8(offset);
  const b1 = view.getUint8(offset + 1);
  const b2 = view.getUint8(offset + 2);
  const b3 = view.getUint8(offset + 3);
  return String.fromCharCode(b3, b2, b1, b0);
}

function netgameFlagLabel(flagType: number, teamIndex: number): string {
  const team = teamIndex === 0 ? "Red" : teamIndex === 1 ? "Blue" : "Neutral";
  switch (flagType) {
    case 0:
      return `${team} CTF Flag`;
    case 1:
      return `${team} CTF Vehicle`;
    case 2:
      return "Oddball Spawn";
    case 3:
      return "Race Checkpoint";
    case 4:
      return "Race Vehicle";
    case 6:
      return "Teleporter From";
    case 7:
      return "Teleporter To";
    case 8:
      return "Hill Marker";
    default:
      return `Flag #${flagType}`;
  }
}

/**
 * Pure TypeScript parser for Halo Xbox (v5), PC (v7), and Custom Edition (v609) .map files.
 * Extracts weapon, vehicle, equipment, biped, actor tags AND scnr spawns + netgame flags for the 2D Radar.
 */
export function parseMapBuffer(buffer: ArrayBuffer): InspectedMapTags {
  if (buffer.byteLength < 2048) {
    throw new Error("File is smaller than a 2048-byte Halo cache header.");
  }

  const view = new DataView(buffer);
  const magic = readTag4(view, 0);
  if (magic !== "head") {
    throw new Error(`Invalid Halo .map header magic ("${magic}"). Expected "head".`);
  }

  const version = view.getUint32(4, true);
  const mapName = readAscii(view, 0x20, 32) || "unknown_map";
  const tagIndexOffset = view.getUint32(0x10, true);
  const tagIndexSize = view.getUint32(0x14, true);

  let engineLabel = `Version ${version}`;
  let baseTagMemoryAddress = 0x40440000;
  if (version === 5) {
    engineLabel = "Halo Xbox (v5)";
    baseTagMemoryAddress = 0x803a6000;
  } else if (version === 7) {
    engineLabel = "Halo PC (v7)";
  } else if (version === 609) {
    engineLabel = "Halo Custom Edition (v609)";
  }

  const result: InspectedMapTags = {
    mapName,
    version,
    engineLabel,
    weapons: [],
    vehicles: [],
    equipment: [],
    bipeds: [],
    actors: [],
    scenery: [],
    spawns: [],
    flags: [],
  };

  if (tagIndexOffset === 0 || tagIndexOffset + 40 > view.byteLength) {
    return result;
  }

  const tagArrayPtr = view.getUint32(tagIndexOffset + 0x00, true);
  const scenarioTagId = view.getUint32(tagIndexOffset + 0x04, true);
  const tagCount = Math.min(view.getUint32(tagIndexOffset + 0x0c, true), 16384);

  const firstTagFileOffset =
    tagArrayPtr >= baseTagMemoryAddress
      ? tagIndexOffset + (tagArrayPtr - baseTagMemoryAddress)
      : tagIndexOffset + 40;

  if (firstTagFileOffset < tagIndexOffset || firstTagFileOffset >= view.byteLength) {
    return result;
  }

  const ptrToOffset = (ptr: number): number => {
    if (ptr < baseTagMemoryAddress) return -1;
    const rel = ptr - baseTagMemoryAddress;
    const fileOff = tagIndexOffset + rel;
    if (fileOff >= tagIndexOffset && fileOff < tagIndexOffset + tagIndexSize && fileOff < view.byteLength) {
      return fileOff;
    }
    return -1;
  };

  let scnrDataPtr = 0;
  const entrySize = 32;
  const maxEntries = Math.min(tagCount, Math.floor((view.byteLength - firstTagFileOffset) / entrySize));

  for (let i = 0; i < maxEntries; i++) {
    const off = firstTagFileOffset + i * entrySize;
    const groupTag = readTag4(view, off);
    const datumId = view.getUint32(off + 0x0c, true);
    if (groupTag === "scnr" && (datumId === scenarioTagId || scnrDataPtr === 0)) {
      scnrDataPtr = view.getUint32(off + 0x14, true);
    }

    if (!["weap", "vehi", "eqip", "bipd", "actv", "scen"].includes(groupTag)) continue;

    const namePtr = view.getUint32(off + 0x10, true);
    const nameOffset = ptrToOffset(namePtr);
    if (nameOffset < 0) continue;

    const tagPath = readAscii(view, nameOffset, 256);
    if (!tagPath) continue;

    if (groupTag === "weap") result.weapons.push(tagPath);
    else if (groupTag === "vehi") result.vehicles.push(tagPath);
    else if (groupTag === "eqip") result.equipment.push(tagPath);
    else if (groupTag === "bipd") result.bipeds.push(tagPath);
    else if (groupTag === "actv") result.actors.push(tagPath);
    else if (groupTag === "scen") {
      const dataPtr = view.getUint32(off + 0x14, true);
      const dataOff = ptrToOffset(dataPtr);
      let boundingRadius = 0;
      let hasModel = false;
      let hasCollision = false;
      if (dataOff >= 0 && dataOff + 0x80 <= view.byteLength) {
        const r = view.getFloat32(dataOff + 0x04, true);
        if (Number.isFinite(r)) boundingRadius = r;
        hasModel = view.getUint32(dataOff + 0x34, true) !== 0xffffffff;
        hasCollision = view.getUint32(dataOff + 0x7c, true) !== 0xffffffff;
      }
      result.scenery.push({ tagPath, boundingRadius, hasModel, hasCollision });
    }
  }

  // Extract scenario players (0x354, stride 0x34) & netgame_flags (0x378, stride 0x94)
  if (scnrDataPtr >= baseTagMemoryAddress) {
    const scnrOff = ptrToOffset(scnrDataPtr);
    if (scnrOff >= 0 && scnrOff + 0x384 <= view.byteLength) {
      const playersCount = Math.min(view.getUint32(scnrOff + 0x354, true), 512);
      const playersPtr = view.getUint32(scnrOff + 0x358, true);
      const playersOff = ptrToOffset(playersPtr);
      const spawns: MapSpawnPoint[] = [];
      if (playersOff >= 0) {
        for (let i = 0; i < playersCount; i++) {
          const rec = playersOff + i * 0x34;
          if (rec + 0x14 > view.byteLength) break;
          const x = view.getFloat32(rec + 0x00, true);
          const y = view.getFloat32(rec + 0x04, true);
          const z = view.getFloat32(rec + 0x08, true);
          const teamIndex = view.getInt16(rec + 0x10, true);
          if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
            spawns.push({ x, y, z, teamIndex });
          }
        }
      }
      result.spawns = spawns;

      const flagsCount = Math.min(view.getUint32(scnrOff + 0x378, true), 256);
      const flagsPtr = view.getUint32(scnrOff + 0x37c, true);
      const flagsOff = ptrToOffset(flagsPtr);
      const flags: MapNetgameFlag[] = [];
      if (flagsOff >= 0) {
        for (let i = 0; i < flagsCount; i++) {
          const rec = flagsOff + i * 0x94;
          if (rec + 0x14 > view.byteLength) break;
          const x = view.getFloat32(rec + 0x00, true);
          const y = view.getFloat32(rec + 0x04, true);
          const z = view.getFloat32(rec + 0x08, true);
          const flagType = view.getInt16(rec + 0x10, true);
          const teamIndex = view.getInt16(rec + 0x12, true);
          if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
            flags.push({
              x,
              y,
              z,
              flagType,
              teamIndex,
              label: netgameFlagLabel(flagType, teamIndex),
            });
          }
        }
      }
      result.flags = flags;
    }
  }

  return result;
}
