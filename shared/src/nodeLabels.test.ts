import { secondaryLine, subnetAccess, subnetAccessText, subnetLabel } from "./nodeLabels.js";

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
