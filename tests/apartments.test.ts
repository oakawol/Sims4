import { describe, expect, it } from "vitest";
import { buildingSprite, deltaSnapshot, flatForHousehold, liftTravel } from "../shared/apartments";
import { building, createState, INTERIOR_LAYOUT_VERSION, migrateLayouts } from "../shared/world";

describe("apartments", () => {
  it("assigns flats four to a floor with stable doors", () => {
    expect(flatForHousehold("aangan", 0).door).toBe("aangan-101");
    expect(flatForHousehold("aangan", 5)).toMatchObject({ floor: 1, door: "aangan-202" });
    expect(flatForHousehold("aangan", 7).door).toBe("aangan-204");
    expect(flatForHousehold("aangan", 8)).toMatchObject({ floor: 2, door: "aangan-301" });
  });

  it("clamps invalid flat indices instead of inventing negative floors", () => {
    expect(flatForHousehold("aangan", -3)).toMatchObject({ floor: 0, door: "aangan-101" });
    expect(flatForHousehold("aangan", 2.9).door).toBe("aangan-103");
    expect(flatForHousehold("aangan", Number.NaN).door).toBe("aangan-101");
    expect(flatForHousehold("  ", 0).door).toBe("apartment-101");
  });

  it("uses the lift up to capacity and stairs when it is broken or full", () => {
    expect(liftTravel(0, 3, true, 2)).toEqual({ mode: "lift", minutes: 4 });
    expect(liftTravel(0, 3, false, 2)).toEqual({ mode: "stairs", minutes: 6 });
    expect(liftTravel(0, 3, true, 6).mode).toBe("lift");
    expect(liftTravel(0, 3, true, 7).mode).toBe("stairs");
    expect(liftTravel(3, 0, true, 1)).toEqual({ mode: "lift", minutes: 4 });
  });

  it("charges no travel time on the same floor and clamps bad floors", () => {
    expect(liftTravel(2, 2, true, 1)).toEqual({ mode: "stairs", minutes: 0 });
    expect(liftTravel(-2, 1, true, 1)).toEqual({ mode: "lift", minutes: 2 });
    expect(liftTravel(0, 2, true, Number.NaN).mode).toBe("lift");
  });

  it("sprites cover the apartment kinds the town actually uses", () => {
    expect(buildingSprite("home", "home_garden")).toContain("apt-balcony");
    expect(buildingSprite("playerhome", "playerhome")).toContain("apt-balcony");
    expect(buildingSprite("clinic", "clinic")).toContain("hospital-cross");
    expect(buildingSprite("masjid", "m1")).not.toBe(buildingSprite("mandir", "m1"));
    expect(buildingSprite("unknown", "x")).toContain("building-");
  });

  it("delta snapshots report changed and deleted keys", () => {
    expect(deltaSnapshot({ a: 1, b: 2 }, { a: 1, b: 3 })).toEqual({ b: 3 });
    expect(Object.keys(deltaSnapshot({ a: 1, b: 2 }, { a: 1 }))).toContain("b");
    expect(deltaSnapshot(null, { a: 1 })).toEqual({ a: 1 });
  });

  it("every apartment block has a lift, stairs, and no stacked beds", () => {
    for (const id of ["playerhome", "home_market", "home_garden", "home_lake"]) {
      const props = building(id)!.interior.props;
      expect(props.some(prop => prop.kind === "lift"), id).toBe(true);
      expect(props.some(prop => prop.kind === "stairs"), id).toBe(true);
      const beds = props.filter(prop => prop.kind === "bed");
      const spots = new Set(beds.map(bed => bed.x + "," + bed.y));
      expect(spots.size, id).toBe(beds.length);
    }
  });

  it("home_garden fits all added residents in distinct flat beds", () => {
    const props = building("home_garden")!.interior.props;
    const beds = props.filter(prop => prop.kind === "bed");
    // 17 residents in 16 households (one sibling pair shares a flat),
    // plus spare flats: every bed sits inside a numbered flat.
    expect(beds.length).toBeGreaterThanOrEqual(17);
    expect(beds.every(bed => bed.flatId)).toBe(true);
    const reserved = beds.filter(bed => bed.bedReservedFor).map(bed => bed.bedReservedFor);
    expect(new Set(reserved).size).toBe(reserved.length);
    expect(props.some(prop => prop.id.includes("nightlife-bed"))).toBe(false);
  });

  it("migration converts stacked shared beds to flats and restores lift and stairs in old saves", () => {
    const state: any = createState();
    state.interiorLayoutVersion = 11;
    // Old shared-room save: stacked beds, no lift/stairs.
    state.furniture.home_garden = [
      { id: "home_garden:nightlife-bed4", kind: "bed", name: "Bed", x: 10, y: 9, w: 2, h: 3 },
      { id: "home_garden:nightlife-bed7", kind: "bed", name: "Bed", x: 10, y: 9, w: 2, h: 3 },
      { id: "home_garden:toilet", kind: "toilet", name: "Toilet", x: 20, y: 10, w: 1, h: 1 },
    ];
    migrateLayouts(state);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    const repaired = state.furniture.home_garden;
    expect(repaired.some((prop: any) => prop.id.includes("nightlife-bed"))).toBe(false);
    const beds = repaired.filter((prop: any) => prop.kind === "bed");
    expect(new Set(beds.map((bed: any) => bed.x + "," + bed.y)).size).toBe(beds.length);
    expect(repaired.some((prop: any) => prop.kind === "lift")).toBe(true);
    expect(repaired.some((prop: any) => prop.kind === "stairs")).toBe(true);
  });
});
