import { describe, expect, it } from "vitest";

import { customFieldLines, packDetails, parseDetails, sanitizeDetails } from "@/mitigo/details.js";

describe("details packing", () => {
  it("round-trips affected versions and custom fields", () => {
    const packed = packDetails("The bug.", {
      affectedVersions: "api <= 2.3.4\nportal < 5.1",
      businessImpact: "Regulatory fine risk",
      custom: { jira: "SEC-123" },
    });
    const { clean, details } = parseDetails(packed);
    expect(clean).toBe("The bug.");
    expect(details.affectedVersions).toContain("api <=");
    expect(details.businessImpact).toBe("Regulatory fine risk");
    expect(details.custom.jira).toBe("SEC-123");
  });

  it("leaves the text untouched when nothing is filled in", () => {
    expect(packDetails("Plain.", { affectedVersions: "", businessImpact: "", custom: {} })).toBe(
      "Plain.",
    );
    expect(parseDetails("Plain.").details).toEqual({
      affectedVersions: "",
      businessImpact: "",
      pocLinks: "",
      custom: {},
    });
  });

  it("round-trips external PoC links and drops anything that is not https", () => {
    const packed = packDetails("Bug.", {
      affectedVersions: "",
      businessImpact: "",
      pocLinks: "https://drive.google.com/file/d/abc/view\njavascript:alert(1)\nhttp://1drv.ms/x",
      custom: {},
    });
    const { details } = parseDetails(packed);
    expect(details.pocLinks).toBe("https://drive.google.com/file/d/abc/view");
    expect(
      parseDetails(
        packDetails("Bug.", {
          affectedVersions: "",
          businessImpact: "",
          pocLinks: "https://1drv.ms/a",
          custom: {},
        }),
      ).details.pocLinks,
    ).toBe("https://1drv.ms/a");
  });

  it("replaces rather than duplicates the block on re-pack", () => {
    const once = packDetails("Text", { affectedVersions: "v1", businessImpact: "", custom: {} });
    const twice = packDetails(once, { affectedVersions: "v2", businessImpact: "", custom: {} });
    expect(twice.match(/mitigo-details/g)).toHaveLength(2); // open + close only
    expect(parseDetails(twice).details.affectedVersions).toBe("v2");
  });

  it("drops a corrupted block cleanly", () => {
    const bad = "Text\n\n<!--mitigo-details-->\n{not json\n<!--/mitigo-details-->";
    const { clean, details } = parseDetails(bad);
    expect(clean).toBe("Text");
    expect(details.affectedVersions).toBe("");
  });

  it("sanitizes keys and clamps values", () => {
    const d = sanitizeDetails({
      affectedVersions: "x".repeat(5000),
      custom: { "bad key!": "1", ok_key: "y".repeat(3000) },
    });
    expect(d.affectedVersions).toHaveLength(4000);
    expect(Object.keys(d.custom)).toEqual(["ok_key"]);
    expect(d.custom.ok_key).toHaveLength(2000);
  });

  it("labels custom field lines for exports", () => {
    const lines = customFieldLines(
      { affectedVersions: "", businessImpact: "", custom: { jira: "SEC-9", empty: "" } },
      [
        { key: "jira", label: "Jira ticket" },
        { key: "empty", label: "Empty" },
      ],
    );
    expect(lines).toEqual(["Jira ticket: SEC-9"]);
  });
});
