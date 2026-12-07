import { secondaryLine, subnetAccess, subnetAccessText, subnetAriaCue, subnetCidr, subnetLabel } from "./nodeLabels.js";

const subnet = (attrs: Record<string, boolean | string>) => ({ type: "ec2:subnet", name: "app-a", attrs });
const instance = (name: string, resourceId: string | undefined) => ({
  type: "ec2:instance",
  name,
  attrs: resourceId === undefined ? {} : { resourceId },
});

describe("subnetAccess", () => {
  it("is public only when the subnet maps public IPs on launch", () => {
    expect(subnetAccess(subnet({ mapPublicIpOnLaunch: true }))).toBe("public");
    expect(subnetAccess(subnet({ mapPublicIpOnLaunch: false }))).toBe("private");
    expect(subnetAccess(subnet({}))).toBe("private");
  });

  it("is undefined for anything that is not a subnet", () => {
    expect(subnetAccess({ type: "ec2:vpc", attrs: { mapPublicIpOnLaunch: true } })).toBeUndefined();
  });

  it("writes the cue as text", () => {
    expect(subnetAccessText("public")).toBe("Public");
    expect(subnetAccessText("private")).toBe("Private");
  });
});

describe("subnetLabel", () => {
  it("appends the cue to subnet names only", () => {
    expect(subnetLabel(subnet({ mapPublicIpOnLaunch: true }))).toBe("app-a \u00b7 Public");
    expect(subnetLabel(subnet({}))).toBe("app-a \u00b7 Private");
    expect(subnetLabel({ type: "ec2:vpc", name: "main", attrs: {} })).toBe("main");
  });
});

describe("subnetCidr", () => {
  it("returns the trimmed CIDR of a subnet", () => {
    expect(subnetCidr(subnet({ cidr: " 10.0.1.0/24 " }))).toBe("10.0.1.0/24");
  });
  it("is undefined when missing, empty, or not a string", () => {
    expect(subnetCidr(subnet({}))).toBeUndefined();
    expect(subnetCidr(subnet({ cidr: "  " }))).toBeUndefined();
    expect(subnetCidr(subnet({ cidr: true }))).toBeUndefined();
  });
  it("is undefined for anything that is not a subnet", () => {
    expect(subnetCidr({ type: "ec2:vpc", attrs: { cidr: "10.0.0.0/16" } })).toBeUndefined();
  });
});

describe("subnetLabel with a CIDR", () => {
  it("puts the CIDR after the cue, and adds no separator without one", () => {
    expect(subnetLabel(subnet({ cidr: "10.0.1.0/24" }))).toBe("app-a \u00b7 Private \u00b7 10.0.1.0/24");
    expect(subnetLabel(subnet({ cidr: "10.0.2.0/24", mapPublicIpOnLaunch: true }))).toBe(
      "app-a \u00b7 Public \u00b7 10.0.2.0/24",
    );
    expect(subnetLabel(subnet({}))).toBe("app-a \u00b7 Private");
    expect(subnetLabel({ type: "ec2:vpc", name: "main", attrs: { cidr: "10.0.0.0/16" } })).toBe("main");
  });
});

describe("subnetAriaCue", () => {
  it("lists the access and the CIDR when known", () => {
    expect(subnetAriaCue(subnet({ cidr: "10.0.1.0/24" }))).toBe("private, 10.0.1.0/24");
    expect(subnetAriaCue(subnet({ mapPublicIpOnLaunch: true }))).toBe("public");
    expect(subnetAriaCue({ type: "ec2:vpc", attrs: {} })).toBeUndefined();
  });
});

describe("secondaryLine", () => {
  it("shows the instance ID under a Name tag", () => {
    expect(secondaryLine(instance("web-01", "i-0abc123"), "EC2 instance")).toBe("i-0abc123");
  });

  it("shows the type label when the name already is the instance ID", () => {
    expect(secondaryLine(instance("i-0abc123", "i-0abc123"), "EC2 instance")).toBe("EC2 instance");
  });

  it("shows the type label when there is no instance ID, and for other types", () => {
    expect(secondaryLine(instance("web-01", undefined), "EC2 instance")).toBe("EC2 instance");
    expect(secondaryLine({ type: "s3:bucket", name: "b", attrs: { resourceId: "b" } }, "S3 bucket")).toBe("S3 bucket");
  });
});
