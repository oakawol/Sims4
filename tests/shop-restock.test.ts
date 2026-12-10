import {describe,it,expect} from "vitest";
import {restockShop} from "../shared/sim";

describe("per-shop paid restock",()=>{
  it("pharmacy pays wholesale from its own till for items it sells only",()=>{
    const stock:Record<string,number>={cash:10000,medicine:0,groceries:0,pistol:0};
    const spent=restockShop("pharmacy",stock);
    expect(stock.medicine).toBe(20);
    expect(spent).toBe(800);
    expect(stock.cash).toBe(9200);
    expect(stock.groceries).toBe(0);
    expect(stock.pistol).toBe(0);
  });
  it("a short till restocks only what it can afford",()=>{
    const stock:Record<string,number>={cash:200,medicine:0};
    expect(restockShop("pharmacy",stock)).toBe(200);
    expect(stock.medicine).toBe(5);
    expect(stock.cash).toBe(0);
  });
  it("a broke shop gets no free stock and does not touch other shops",()=>{
    const broke:Record<string,number>={cash:0,groceries:3,petfood:3};
    const rich:Record<string,number>={cash:10000,medicine:0};
    expect(restockShop("grocer",broke)).toBe(0);
    expect(broke.groceries).toBe(3);
    restockShop("pharmacy",rich);
    expect(rich.medicine).toBe(20);
    expect(broke.cash).toBe(0);
  });
  it("gun shop restocks slow guns and smoke, paid from its till",()=>{
    const stock:Record<string,number>={cash:100000,pistol:0,smoke_grenade:0};
    const spent=restockShop("gunshop",stock);
    expect(stock.pistol).toBe(1);
    expect(stock.smoke_grenade).toBe(4);
    expect(spent).toBeGreaterThan(0);
    expect(stock.cash+spent).toBe(100000);
  });
  it("never reduces stock above the cap",()=>{
    const stock:Record<string,number>={cash:10000,medicine:200};
    expect(restockShop("pharmacy",stock)).toBe(0);
    expect(stock.medicine).toBe(200);
    expect(stock.cash).toBe(10000);
  });
});
