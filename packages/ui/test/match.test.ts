import { expect, test } from "bun:test";
import { matchOptions } from "../src/match.ts";

const STATIONS = [
  { value: "LAN", label: "Lancaster", hint: "LAN" },
  { value: "EUS", label: "London Euston", hint: "EUS" },
  { value: "MAN", label: "Manchester Piccadilly", hint: "MAN" },
  { value: "MCV", label: "Manchester Victoria", hint: "MCV" },
  { value: "VIC", label: "London Victoria", hint: "VIC", keywords: "Gatwick" },
];
const find = (query: string) => matchOptions(STATIONS, query).map(({ value }) => value);

// admits: algorithmic: a code typed in full has to beat every name it begins, or Enter chooses the wrong station.
test.each([
  ["man", ["MAN", "MCV"]],
  ["vic", ["VIC", "MCV"]],
  ["LAN", ["LAN"]],
  ["  eus ", ["EUS"]],
  ["gatwick", ["VIC"]],
  ["zzz", []],
])("%p finds its best match first", (query, found) => expect(find(query)).toEqual(found));

// admits: algorithmic: a field opened on its chosen value holds that value's text, which would otherwise match only itself.
test("an untouched field offers every option", () => {
  expect(find("")).toHaveLength(5);
  expect(find("London Euston (EUS)")).toHaveLength(5);
});
