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
    for (const id of ["playerhome", "home_market", "home_garden", "home_station", "home_lake"]) {
      const props = building(id)!.interior.props;
      expect(props.some(prop => prop.kind === "lift"), id).toBe(true);
      expect(props.some(prop => prop.kind === "stairs"), id).toBe(true);
      const beds = props.filter(prop => prop.kind === "bed");
      const spots = new Set(beds.map(bed => bed.x + "," + bed.y));
      expect(spots.size, id).toBe(beds.length);
    }
  });

  it("home_garden fits all eight added residents in distinct beds", () => {
    const beds = building("home_garden")!.interior.props.filter(prop => prop.id.includes("nightlife-bed"));
    expect(beds).toHaveLength(8);
    expect(beds.find(bed => bed.id.endsWith("nightlife-bed7"))).toMatchObject({ x: 40, y: 9 });
    expect(beds.find(bed => bed.id.endsWith("nightlife-bed8"))).toMatchObject({ x: 43, y: 9 });
  });

  it("migration repairs stacked beds and restores lift and stairs in old saves", () => {
    const state: any = createState();
    state.interiorLayoutVersion = 11;
    const garden = state.furniture.home_garden;
    const bed4 = garden.find((prop: any) => prop.id.endsWith("nightlife-bed4"));
    const bed7 = garden.find((prop: any) => prop.id.endsWith("nightlife-bed7"));
    bed7.x = bed4.x; bed7.y = bed4.y;
    state.furniture.home_garden = garden.filter((prop: any) => prop.kind !== "lift" && prop.kind !== "stairs");
    migrateLayouts(state);
    expect(state.interiorLayoutVersion).toBe(INTERIOR_LAYOUT_VERSION);
    const repaired = state.furniture.home_garden;
    expect(repaired.find((prop: any) => prop.id.endsWith("nightlife-bed7"))).toMatchObject({ x: 40, y: 9 });
    expect(repaired.some((prop: any) => prop.kind === "lift")).toBe(true);
    expect(repaired.some((prop: any) => prop.kind === "stairs")).toBe(true);
  });
});
