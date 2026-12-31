import { describe, expect, it } from "vitest";

import { parseVector, scoreCvss } from "@/mitigo/cvss.js";

describe("CVSS score from the picked options", () => {
  it("matches the published scores", () => {
    const v31 = parseVector("3.1", "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H");
    expect(scoreCvss("3.1", v31)).toMatchObject({ score: 9.8, severity: "Critical" });
    const v40 = parseVector(
      "4.0",
      "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N",
    );
    expect(scoreCvss("4.0", v40)).toMatchObject({ score: 9.3, severity: "Critical" });
  });

  it("gives no score until every option is picked", () => {
    expect(scoreCvss("3.1", parseVector("3.1", "AV:N")).score).toBeUndefined();
  });
});
