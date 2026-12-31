import { describe, expect, it } from "vitest";

import {
  accessOf,
  canViewNonMember,
  normalizeAccess,
  publicReportSummary,
  sameAccess,
} from "@/mitigo/access.js";
import { hostnameBlocked, ipIsBlocked, ipv4ToInt, outboundUrlProblem } from "@/mitigo/netguard.js";

describe("normalizeAccess ceilings", () => {
  it("confidential forces private visibility and drops guest access", () => {
    expect(
      normalizeAccess({ visibility: "public", guestAccess: true, confidentiality: "confidential" }),
    ).toEqual({
      visibility: "private",
      guestAccess: false,
      confidentiality: "confidential",
      joinPolicy: "invite",
    });
  });

  it("internal caps visibility at signed_in", () => {
    expect(
      normalizeAccess({ visibility: "public", guestAccess: true, confidentiality: "internal" }),
    ).toEqual({
      visibility: "signed_in",
      guestAccess: false,
      confidentiality: "internal",
      joinPolicy: "invite",
    });
  });

  it("public confidentiality allows public visibility with guests", () => {
    expect(
      normalizeAccess({ visibility: "public", guestAccess: true, confidentiality: "public" }),
    ).toEqual({
      visibility: "public",
      guestAccess: true,
      confidentiality: "public",
      joinPolicy: "invite",
    });
  });

  it("falls back to safe defaults for unknown values and preserves current on partial input", () => {
    expect(normalizeAccess({ visibility: "everyone", confidentiality: "secret" })).toEqual({
      visibility: "private",
      guestAccess: false,
      confidentiality: "internal",
      joinPolicy: "invite",
    });
    expect(
      normalizeAccess({ visibility: "signed_in" }, { confidentiality: "confidential" }).visibility,
    ).toBe("private");
    expect(accessOf(undefined)).toEqual({
      visibility: "private",
      guestAccess: false,
      confidentiality: "internal",
      joinPolicy: "invite",
    });
    expect(
      accessOf({ access: { visibility: "public", guestAccess: true, confidentiality: "public" } })
        .guestAccess,
    ).toBe(true);
  });

  it("detects unchanged access", () => {
    expect(
      sameAccess(
        { visibility: "public", guestAccess: true, confidentiality: "public" },
        { visibility: "public", guestAccess: true, confidentiality: "public" },
      ),
    ).toBe(true);
    expect(sameAccess({ visibility: "private" }, { visibility: "signed_in" })).toBe(false);
  });
});

describe("canViewNonMember", () => {
  const pub = { visibility: "public", guestAccess: true, confidentiality: "public" };
  const pubNoGuests = { visibility: "public", guestAccess: false, confidentiality: "public" };
  const signed = { visibility: "signed_in", confidentiality: "internal" };
  const priv = { visibility: "private", confidentiality: "public" };
  const conf = { visibility: "signed_in", confidentiality: "confidential" };

  it("anonymous viewers need public visibility with guest access on", () => {
    expect(canViewNonMember(pub, { signedIn: false })).toBe(true);
    expect(canViewNonMember(pubNoGuests, { signedIn: false })).toBe(false);
    expect(canViewNonMember(signed, { signedIn: false })).toBe(false);
    expect(canViewNonMember(priv, { signedIn: false })).toBe(false);
  });

  it("signed-in viewers see signed_in and public projects", () => {
    expect(canViewNonMember(signed, { signedIn: true })).toBe(true);
    expect(canViewNonMember(pubNoGuests, { signedIn: true })).toBe(true);
    expect(canViewNonMember(priv, { signedIn: true })).toBe(false);
    expect(canViewNonMember(conf, { signedIn: true })).toBe(false);
  });
});

describe("publicReportSummary strips sensitive fields", () => {
  it("keeps only the public fields", () => {
    const s = publicReportSummary({
      ref_id: "MTG-0007",
      title: "SQLi",
      severity: "High",
      status: "Reported",
      poc: "secret payload",
      steps: "secret steps",
      impact: "secret impact",
      remediation: "secret fix",
      comments: [{ text: "x" }],
      files: [{ name: "poc.txt" }],
      details: { affectedVersions: "1.0" },
    });
    expect(s).toEqual({
      refId: "MTG-0007",
      title: "SQLi",
      severity: "High",
      status: "Reported",
      type: "",
      cve: "",
      cvss: "",
      createdAt: null,
      closedAt: null,
    });
    expect(JSON.stringify(s)).not.toContain("secret");
  });
});

describe("SSRF guard (netguard)", () => {
  it("parses dotted, decimal and hex IPv4 forms", () => {
    expect(ipv4ToInt("127.0.0.1")).toBe(2130706433);
    expect(ipv4ToInt("2130706433")).toBe(2130706433);
    expect(ipv4ToInt("0x7f000001")).toBe(2130706433);
    expect(ipv4ToInt("example.com")).toBeNull();
    expect(ipv4ToInt("999.1.1.1")).toBeNull();
    expect(ipv4ToInt("0300.0250.0001.0001")).toBeNull(); // leading-zero octets rejected
  });

  it("blocks private, loopback, link-local and reserved ranges", () => {
    for (const ip of [
      "127.0.0.1",
      "10.0.0.5",
      "172.16.3.4",
      "172.31.255.255",
      "192.168.1.1",
      "169.254.169.254",
      "100.100.100.200",
      "0.0.0.0",
      "198.18.0.1",
      "224.0.0.1",
      "::1",
      "fe80::1",
      "fd00::1",
      "ff02::1",
      "::ffff:127.0.0.1",
    ]) {
      expect(ipIsBlocked(ip), ip).toBe(true);
    }
    for (const ip of [
      "8.8.8.8",
      "1.1.1.1",
      "172.32.0.1",
      "93.184.216.34",
      "2606:4700:4700::1111",
    ]) {
      expect(ipIsBlocked(ip), ip).toBe(false);
    }
  });

  it("blocks localhost, intranet names and single-label hosts", () => {
    for (const h of [
      "localhost",
      "api.localhost",
      "nas.home",
      "db.internal",
      "router",
      "metadata.google.internal",
    ]) {
      expect(hostnameBlocked(h), h).toBe(true);
    }
    expect(hostnameBlocked("example.com")).toBe(false);
    expect(hostnameBlocked("s3.eu-west-1.amazonaws.com")).toBe(false);
  });

  it("validates outbound URLs by scheme and credentials", () => {
    expect(outboundUrlProblem("https://hooks.example.com/mitigo")).toBeNull();
    expect(outboundUrlProblem("http://hooks.example.com/x")).toMatch(/https/);
    expect(outboundUrlProblem("http://192.168.1.10/backup", { allowHttp: true })).toMatch(
      /private/,
    );
    expect(outboundUrlProblem("https://169.254.169.254/latest/meta-data/")).toMatch(/private/);
    expect(outboundUrlProblem("https://user:pass@example.com/hook")).toMatch(/credentials/);
    expect(outboundUrlProblem("ftp://example.com/x")).toMatch(/https/);
    expect(outboundUrlProblem("not a url")).toMatch(/valid/);
    expect(outboundUrlProblem("http://2130706433/admin", { allowHttp: true })).toMatch(/private/);
  });
});
