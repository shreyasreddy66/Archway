import { afterEach, beforeAll, describe, expect, jest, test } from "@jest/globals";
import {
  graphSchema,
  subsystemView,
  withDeclaredDependencies,
  type Graph,
  type Node,
} from "@aws-diagrammer/shared";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ElkNode } from "elkjs";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { installReactFlowEnvironment } from "../test/reactFlowEnvironment.js";
import { fixtureRules } from "../test/rulesFixture.js";
import ArchitectureCanvas from "./ArchitectureCanvas.js";
import {
  awsIconBase,
  awsIconRelease,
  iconFileFor,
  iconlessContainerTypes,
  iconUrlFor,
  supportedNodeTypes,
} from "./awsIcons.js";
import { toFlowEdges, toFlowNodes } from "./flowModel.js";
import { layoutNetworkGraph, type ElkLayout } from "./layout.js";

const currentDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(currentDirectory, "../../..");
const iconDirectory = resolve(repositoryRoot, "frontend/public/assets/aws");

const loadGoldenGraph = async (): Promise<Graph> =>
  graphSchema.parse(
    JSON.parse(await readFile(resolve(repositoryRoot, "fixtures/golden/minimal-network-graph.json"), "utf8")),
  );

const deterministicLayout: ElkLayout = (graph) => {
  const place = (node: ElkNode): ElkNode => {
    const children = node.children?.map((child, index) => ({ ...place(child), x: 24 + index * 220, y: 36 }));
    return { ...node, ...(children === undefined ? {} : { children }) };
  };
  return Promise.resolve(place(graph));
};

const resource = (id: string, type: string, parentId: string, attrs: Node["attrs"] = {}): Node => ({
  id,
  type,
  name: id.slice(id.lastIndexOf("/") + 1),
  region: "us-gov-west-1",
  parentId,
  attachments: [],
  tags: {},
  tagReadState: "unknown",
  attrs,
});

const withRouting = (graph: Graph): Graph => {
  const subnet = graph.nodes.find((node) => node.type === "ec2:subnet");
  const vpc = graph.nodes.find((node) => node.type === "ec2:vpc");
  if (subnet === undefined || vpc === undefined) {
    throw new Error("golden graph lacks a VPC and subnet");
  }
  const igw = resource("arn:aws-us-gov:ec2:us-gov-west-1:111122223333:internet-gateway/igw-fixture", "ec2:internet-gateway", vpc.id);
  return graphSchema.parse({
    nodes: [...graph.nodes, igw],
    edges: [{ source: subnet.id, target: igw.id, kind: "route", origin: "discovered", label: "0.0.0.0/0" }],
  });
};

beforeAll(() => {
  installReactFlowEnvironment();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("flow model", () => {
  test("gives subnets a text cue and EC2 instances their instance ID", async () => {
    const graph = await loadGoldenGraph();
    const subnet = graph.nodes.find((node) => node.type === "ec2:subnet");
    const az = graph.nodes.find((node) => node.type === "container:availability-zone");
    if (subnet === undefined || az === undefined) {
      throw new Error("golden graph lacks a subnet and AZ");
    }
    const publicSubnet: Node = { ...subnet, id: `${subnet.id}-pub`, attrs: { ...subnet.attrs, mapPublicIpOnLaunch: true } };
    const tagged = resource("arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-0abc", "ec2:instance", subnet.id, {
      resourceId: "i-0abc",
    });
    const untagged = resource("arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-0def", "ec2:instance", subnet.id, {
      resourceId: "i-0def",
    });
    const noCidr: Node = { ...subnet, id: `${subnet.id}-nocidr`, name: "no-cidr", attrs: {} };
    const named: Node = { ...tagged, name: "web-01" };
    const full = graphSchema.parse({ nodes: [...graph.nodes, publicSubnet, noCidr, named, untagged], edges: [] });
    const nodes = toFlowNodes(full, await layoutNetworkGraph(full, deterministicLayout));
    const byId = new Map(nodes.map((node) => [node.id, node]));

    expect(byId.get(subnet.id)?.data.cue).toBe("Private");
    expect(byId.get(subnet.id)?.data.cidr).toBe("192.0.2.0/28");
    expect(byId.get(subnet.id)?.ariaLabel).toBe("Subnet fixture-subnet, private, 192.0.2.0/28");
    expect(byId.get(publicSubnet.id)?.data.cue).toBe("Public");
    expect(byId.get(publicSubnet.id)?.data.variant).toBe("public-subnet");
    expect(byId.get(publicSubnet.id)?.ariaLabel).toBe("Subnet fixture-subnet, public, 192.0.2.0/28");
    expect(byId.get(noCidr.id)?.data.cidr).toBeUndefined();
    expect(byId.get(noCidr.id)?.ariaLabel).toBe("Subnet no-cidr, private");
    expect(byId.get(az.id)?.data.cue).toBeUndefined();
    expect(byId.get(named.id)?.data.label).toBe("web-01");
    expect(byId.get(named.id)?.data.secondary).toBe("i-0abc");
    expect(byId.get(named.id)?.ariaLabel).toBe("EC2 instance web-01, i-0abc");
    expect(byId.get(untagged.id)?.data.label).toBe("i-0def");
    expect(byId.get(untagged.id)?.data.secondary).toBe("EC2 instance");
  });

  test("maps parent IDs and deterministic positions into React Flow nodes", async () => {
    const graph = await loadGoldenGraph();
    const geometry = await layoutNetworkGraph(graph, deterministicLayout);
    const nodes = toFlowNodes(graph, geometry);

    expect(nodes.map((node) => [node.id, node.parentId, node.type])).toEqual([
      ["region:aws-us-gov:us-gov-west-1", undefined, "container"],
      ["arn:aws-us-gov:ec2:us-gov-west-1:111122223333:vpc/vpc-fixture", "region:aws-us-gov:us-gov-west-1", "container"],
      [
        "az:aws-us-gov:us-gov-west-1a:vpc-fixture",
        "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:vpc/vpc-fixture",
        "container",
      ],
      [
        "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:subnet/subnet-fixture",
        "az:aws-us-gov:us-gov-west-1a:vpc-fixture",
        "container",
      ],
    ]);
    for (const node of nodes) {
      const box = geometry.find((entry) => entry.id === node.id);
      expect(node.position).toEqual({ x: box?.x, y: box?.y });
      expect([node.width, node.height]).toEqual([box?.width, box?.height]);
    }
    expect(toFlowNodes(graph, [...geometry].reverse())).toEqual(nodes);
  });

  test("directs edges in traffic order with labels and arrowheads", async () => {
    const graph = withRouting(await loadGoldenGraph());
    const [edge] = toFlowEdges(graph);

    expect(edge).toMatchObject({
      source: "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:subnet/subnet-fixture",
      target: "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:internet-gateway/igw-fixture",
      label: "0.0.0.0/0",
      markerEnd: { type: "arrowclosed" },
    });
  });
});

/** The golden graph plus a gateway whose ConnectsTo tag names it and an unknown host. */
const withDeclared = async (): Promise<Graph> => {
  const routed = withRouting(await loadGoldenGraph());
  const nodes = routed.nodes.map((node) =>
    node.type === "ec2:internet-gateway"
      ? { ...node, tagReadState: "known" as const, tags: { "Fixture.ConnectsTo": "fixture-vpc:license-server" } }
      : node,
  );
  return withDeclaredDependencies({ ...routed, nodes }, fixtureRules).graph;
};

describe("declared dependencies on the canvas", () => {
  test("styles declared edges apart from discovered ones and names them", async () => {
    const edges = toFlowEdges(await withDeclared());
    const declared = edges.filter((edge) => edge.className?.includes("diagram-edge--declared"));
    const discovered = edges.filter((edge) => edge.className?.includes("diagram-edge--discovered"));
    expect(declared).toHaveLength(2);
    expect(discovered).toHaveLength(1);
    expect(declared.every((edge) => edge.ariaLabel?.startsWith("declared connects-to from ") === true)).toBe(true);
    expect(declared.every((edge) => (edge.markerEnd as { type: string }).type === "arrowclosed")).toBe(true);
  });

  test("draws the external stub in an Outside-this-account container", async () => {
    const graph = await withDeclared();
    const nodes = toFlowNodes(graph, await layoutNetworkGraph(graph, deterministicLayout));
    const outside = nodes.find((node) => node.id === "outside-account");
    const stub = nodes.find((node) => node.id === "external:declared:license-server");
    expect(outside).toMatchObject({ type: "container", ariaLabel: "Outside this account Outside this account" });
    expect(stub).toMatchObject({ type: "resource", parentId: "outside-account", ariaLabel: "External reference license-server" });
    expect(stub?.data.variant).toBe("external-declared");
    expect(stub?.data.icon).toBe(`${awsIconBase}generic-application.svg`);
  });

  test("centers and selects on request without remounting the canvas", async () => {
    const graph = await withDeclared();
    const selected: string[] = [];
    const { container, rerender } = render(
      <ArchitectureCanvas graph={graph} layout={deterministicLayout} onSelectNode={(id) => selected.push(id)} />,
    );
    await screen.findByText("license-server");
    const flow = container.querySelector(".react-flow");
    rerender(
      <ArchitectureCanvas
        graph={graph}
        layout={deterministicLayout}
        onSelectNode={(id) => selected.push(id)}
        centerRequest={{ nodeId: "external:declared:license-server" }}
      />,
    );
    await waitFor(() => expect(selected).toEqual(["external:declared:license-server"]));
    await waitFor(() =>
      expect(
        container.querySelector('[data-id="external:declared:license-server"]')?.classList.contains("diagram-node--highlight"),
      ).toBe(true),
    );
    expect(container.querySelector(".react-flow")).toBe(flow);
  });
});

/** Golden graph plus web (Maritime) → untagged app → shared db (Imagery), and a hidden Imagery host. */
const withSubsystems = async (): Promise<Graph> => {
  const golden = await loadGoldenGraph();
  const subnet = golden.nodes.find((node) => node.type === "ec2:subnet");
  if (subnet === undefined) {
    throw new Error("golden graph lacks a subnet");
  }
  const host = (name: string, tags: Record<string, string>): Node => ({
    ...resource(`arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-fixture-${name}`, "ec2:instance", subnet.id),
    name,
    tags,
    tagReadState: "known",
  });
  const nodes = [
    ...golden.nodes,
    host("web", { "Fixture.Subsystem": "Maritime", "Fixture.ConnectsTo": "app" }),
    host("app", { Name: "app", "Fixture.ConnectsTo": "db" }),
    host("db", { Name: "db", "Fixture.Subsystem": "Imagery" }),
    host("imagery-only", { Name: "imagery-only", "Fixture.Subsystem": "Imagery" }),
  ];
  return withDeclaredDependencies(graphSchema.parse({ nodes, edges: [] }), fixtureRules).graph;
};

describe("sub-system views on the canvas", () => {
  const keys = { subsystem: "Fixture.Subsystem" };

  test("styles roles, badges, and accessible names", async () => {
    const graph = await withSubsystems();
    const view = subsystemView(graph, keys, "Maritime");
    const roles = new Map(view.entries.map((entry) => [entry.id, entry]));
    const nodes = toFlowNodes(view.graph, await layoutNetworkGraph(view.graph, deterministicLayout), undefined, roles);
    const byName = (name: string) => nodes.find((node) => node.data.label === name);
    expect(byName("web")).toMatchObject({ className: "diagram-node--member", ariaLabel: "EC2 instance web" });
    expect(byName("app")).toMatchObject({ ariaLabel: "EC2 instance app, needs a sub-system tag" });
    expect(byName("app")?.data.flag).toBe("needs-subsystem-tag");
    expect(byName("db")).toMatchObject({
      className: "diagram-node--shared",
      ariaLabel: "EC2 instance db, shared, sub-system Imagery",
    });
    expect(byName("fixture-subnet")).toMatchObject({ className: "diagram-node--context" });
    expect(byName("imagery-only")).toBeUndefined();
  });

  test("renders the badge and shared label, and switching views keeps the canvas element", async () => {
    const graph = await withSubsystems();
    const view = subsystemView(graph, keys, "Maritime");
    const roles = new Map(view.entries.map((entry) => [entry.id, entry]));
    const { container, rerender } = render(<ArchitectureCanvas graph={graph} layout={deterministicLayout} />);
    await screen.findByText("imagery-only");
    const flow = container.querySelector(".react-flow");
    rerender(<ArchitectureCanvas graph={view.graph} layout={deterministicLayout} roles={roles} searchGraph={graph} />);
    await waitFor(() => expect(screen.queryByText("imagery-only")).toBeNull());
    expect(screen.getByText("Needs a sub-system tag")).not.toBeNull();
    expect(screen.getByText("Imagery")).not.toBeNull();
    expect(container.querySelector(".react-flow")).toBe(flow);
    rerender(<ArchitectureCanvas graph={graph} layout={deterministicLayout} />);
    await screen.findByText("imagery-only");
    expect(container.querySelector(".react-flow")).toBe(flow);
  });

  test("the edge legend hides and shows a kind without moving nodes", async () => {
    const graph = await withSubsystems();
    const { container } = render(<ArchitectureCanvas graph={graph} layout={deterministicLayout} />);
    await screen.findByText("web");
    const declaredEdges = () => container.querySelectorAll(".react-flow__edge.diagram-edge--declared").length;
    await waitFor(() => expect(declaredEdges()).toBe(2));
    const position = container.querySelector('[data-id$="i-fixture-web"]')?.getAttribute("style");
    const toggle = screen.getByRole("checkbox", { name: "Declared dependencies (ConnectsTo)" });
    fireEvent.click(toggle);
    await waitFor(() => expect(declaredEdges()).toBe(0));
    expect(container.querySelector('[data-id$="i-fixture-web"]')?.getAttribute("style")).toBe(position);
    fireEvent.click(toggle);
    await waitFor(() => expect(declaredEdges()).toBe(2));
  });

  test("the compliance chip counts only the drawn view", async () => {
    const graph = await withSubsystems();
    const view = subsystemView(graph, keys, "Maritime");
    const result = (nodeId: string, state: "compliant" | "non-compliant" | "unknown") => ({ nodeId, state, violations: [], review: [] });
    const hiddenId = "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-fixture-imagery-only";
    const webId = "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-fixture-web";
    const appId = "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-fixture-app";
    const compliance = new Map([
      [hiddenId, result(hiddenId, "non-compliant")],
      [webId, result(webId, "non-compliant")],
      [appId, result(appId, "unknown")],
    ]);
    const { rerender } = render(<ArchitectureCanvas graph={graph} layout={deterministicLayout} compliance={compliance} />);
    expect((await screen.findByRole("button", { name: "2 non-compliant, 1 unknown: show the tag overlay" })).textContent).toBe(
      "2 non-compliant, 1 unknown",
    );
    rerender(<ArchitectureCanvas graph={view.graph} layout={deterministicLayout} compliance={compliance} />);
    await waitFor(() => expect(screen.getByText("1 non-compliant, 1 unknown")).not.toBeNull());
  });

  test("the tag overlay outlines non-compliant resources on both views, combined with role and highlight classes", async () => {
    const graph = await withSubsystems();
    const view = subsystemView(graph, keys, "Maritime");
    const roles = new Map(view.entries.map((entry) => [entry.id, entry]));
    const webId = "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-fixture-web";
    const dbId = "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-fixture-db";
    const compliance = new Map([
      [webId, { nodeId: webId, state: "non-compliant" as const, violations: [], review: [] }],
      [dbId, { nodeId: dbId, state: "compliant" as const, violations: [], review: [] }],
    ]);
    const { container, rerender } = render(<ArchitectureCanvas graph={graph} layout={deterministicLayout} compliance={compliance} />);
    await screen.findByText("web");
    const flow = container.querySelector(".react-flow");
    const webNode = () => container.querySelector(`[data-id="${webId}"]`);
    const position = webNode()?.getAttribute("style");
    expect(webNode()?.classList.contains("diagram-node--non-compliant")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "1 non-compliant: show the tag overlay" }));
    await waitFor(() => expect(webNode()?.classList.contains("diagram-node--non-compliant")).toBe(true));
    expect(webNode()?.getAttribute("aria-label")).toBe("EC2 instance web, non-compliant");
    expect(container.querySelector(`[data-id="${dbId}"]`)?.classList.contains("diagram-node--non-compliant")).toBe(false);
    expect(webNode()?.getAttribute("style")).toBe(position);

    rerender(
      <ArchitectureCanvas
        graph={view.graph}
        layout={deterministicLayout}
        roles={roles}
        compliance={compliance}
        centerRequest={{ nodeId: webId }}
      />,
    );
    await waitFor(() =>
      expect([...(webNode()?.classList ?? [])].filter((name) => name.startsWith("diagram-node--")).sort()).toEqual([
        "diagram-node--highlight",
        "diagram-node--member",
        "diagram-node--non-compliant",
      ]),
    );

    fireEvent.click(screen.getByRole("checkbox", { name: "Tag overlay" }));
    await waitFor(() => expect(webNode()?.classList.contains("diagram-node--non-compliant")).toBe(false));
    expect(container.querySelector(".react-flow")).toBe(flow);
  });

  test("lays the same view out identically twice", async () => {
    const view = subsystemView(await withSubsystems(), keys, "Maritime");
    expect(await layoutNetworkGraph(view.graph)).toEqual(await layoutNetworkGraph(view.graph));
  });

  test("search finds resources the view hides and asks to reveal them", async () => {
    const graph = await withSubsystems();
    const view = subsystemView(graph, keys, "Maritime");
    const revealed: string[] = [];
    render(
      <ArchitectureCanvas
        graph={view.graph}
        layout={deterministicLayout}
        searchGraph={graph}
        onRevealHidden={(id) => revealed.push(id)}
      />,
    );
    await screen.findByText("web");
    fireEvent.change(screen.getByLabelText("Search resources"), { target: { value: "imagery-only" } });
    fireEvent.click(await screen.findByRole("button", { name: /imagery-only/u }));
    expect(revealed).toEqual(["arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/i-fixture-imagery-only"]);
  });
});

describe("bundled AWS icons", () => {
  test("resolves every Milestone 1 and 2 resource type to a bundled icon from the recorded release", async () => {
    const manifest = JSON.parse(await readFile(resolve(iconDirectory, "manifest.json"), "utf8")) as {
      release: string;
      icons: Record<string, string>;
    };

    expect(awsIconRelease).toBe("07312026");
    expect(manifest.release).toBe(`AWS Architecture Icons ${awsIconRelease}`);
    for (const type of supportedNodeTypes) {
      for (const attrs of [{}, { mapPublicIpOnLaunch: true }]) {
        const url = iconUrlFor({ type, attrs });
        if (iconlessContainerTypes.includes(type)) {
          expect(url).toBeUndefined();
          continue;
        }
        expect(url?.startsWith(awsIconBase)).toBe(true);
        expect(url).not.toMatch(/^https?:|\/\//u);
        const file = iconFileFor({ type, attrs }) ?? "";
        expect(Object.keys(manifest.icons)).toContain(file);
        expect(manifest.icons[file]).toContain(awsIconRelease);
        expect(existsSync(resolve(iconDirectory, file))).toBe(true);
      }
    }
  });

  test("uses group icons for containers and the public/private subnet variants", () => {
    expect(iconFileFor({ type: "container:region", attrs: {} })).toBe("region.svg");
    expect(iconFileFor({ type: "ec2:subnet", attrs: { mapPublicIpOnLaunch: true } })).toBe("public-subnet.svg");
    expect(iconFileFor({ type: "ec2:subnet", attrs: {} })).toBe("private-subnet.svg");
    expect(iconFileFor({ type: "external:something-new", attrs: {} })).toBe("router.svg");
  });

  test("covers every Milestone 2 node type and picks attribute variants", () => {
    const milestoneTwoTypes = [
      "ec2:instance",
      "ec2:transit-gateway",
      "ec2:vpc-peering-connection",
      "autoscaling:group",
      "eks:cluster",
      "eks:nodegroup",
      "elb:load-balancer",
      "elb:target-group",
      "ecs:cluster",
      "ecs:service",
      "lambda:function",
      "rds:db-instance",
      "rds:db-cluster",
      "dynamodb:table",
      "s3:bucket",
      "efs:file-system",
      "elasticache:replication-group",
      "elasticache:cache-cluster",
      "opensearch:domain",
    ];
    for (const type of milestoneTwoTypes) {
      expect(supportedNodeTypes).toContain(type);
      expect(iconFileFor({ type, attrs: {} })).not.toBe("router.svg");
    }
    expect(iconFileFor({ type: "elb:load-balancer", attrs: { loadBalancerType: "network" } })).toBe("network-load-balancer.svg");
    expect(iconFileFor({ type: "elb:load-balancer", attrs: { loadBalancerType: "application" } })).toBe(
      "application-load-balancer.svg",
    );
    expect(iconFileFor({ type: "elasticache:cache-cluster", attrs: { engine: "memcached" } })).toBe("elasticache-memcached.svg");
    expect(iconFileFor({ type: "elasticache:replication-group", attrs: { engine: "redis" } })).toBe("elasticache-redis.svg");
    expect(iconFileFor({ type: "container:regional-services", attrs: {} })).toBeUndefined();
  });

  test("bundled SVGs reference no remote resources", async () => {
    const manifest = JSON.parse(await readFile(resolve(iconDirectory, "manifest.json"), "utf8")) as {
      icons: Record<string, string>;
    };
    for (const file of Object.keys(manifest.icons)) {
      const svg = await readFile(resolve(iconDirectory, file), "utf8");
      const urls = svg.match(/https?:\/\/[^"'\s)]+/gu) ?? [];
      expect(urls.filter((url) => !url.startsWith("http://www.w3.org/"))).toEqual([]);
      expect(svg).not.toMatch(/<(?:image|use)[^>]+href=["']https?:/u);
    }
  });
});

describe("ArchitectureCanvas", () => {
  test("renders nested Region, VPC, AZ, and subnet groups from the golden graph", async () => {
    const graph = await loadGoldenGraph();
    const { container } = render(<ArchitectureCanvas graph={graph} layout={deterministicLayout} />);

    expect(await screen.findByText("us-gov-west-1")).not.toBeNull();
    expect(screen.getByText("fixture-vpc")).not.toBeNull();
    expect(screen.getByText("us-gov-west-1a")).not.toBeNull();
    expect(screen.getByText("fixture-subnet")).not.toBeNull();
    const subnetNode = container.querySelector('[data-id="arn:aws-us-gov:ec2:us-gov-west-1:111122223333:subnet/subnet-fixture"]');
    expect(subnetNode?.querySelector(".diagram-container--private-subnet")).not.toBeNull();
    expect(subnetNode?.querySelector(".diagram-container__cidr")?.textContent).toBe("192.0.2.0/28");
  });

  test("exposes pan/zoom and fit-to-screen controls and invokes fit view", async () => {
    const fits: number[] = [];
    render(<ArchitectureCanvas graph={await loadGoldenGraph()} layout={deterministicLayout} onFitView={() => fits.push(1)} />);

    await screen.findByText("fixture-vpc");
    expect(screen.getByRole("button", { name: /zoom in/iu })).not.toBeNull();
    expect(screen.getByRole("button", { name: /zoom out/iu })).not.toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Fit to screen" }));
      await Promise.resolve();
    });
    await waitFor(() => expect(fits).toEqual([1]));
  });

  test("lets keyboard users focus canvas nodes with accessible names", async () => {
    render(<ArchitectureCanvas graph={withRouting(await loadGoldenGraph())} layout={deterministicLayout} />);
    await screen.findByText("fixture-subnet");

    const subnet = screen.getByLabelText("Subnet fixture-subnet, private, 192.0.2.0/28");
    const gateway = screen.getByLabelText("Internet gateway igw-fixture");
    expect(subnet.getAttribute("tabindex")).toBe("0");
    expect(gateway.getAttribute("tabindex")).toBe("0");
    act(() => {
      gateway.focus();
    });
    expect(document.activeElement).toBe(gateway);
    expect(screen.getByLabelText("Region us-gov-west-1")).not.toBeNull();
  });

  test("renders from cached data while fetches to non-local origins are blocked", async () => {
    const requested: string[] = [];
    const blockedFetch = (input: RequestInfo | URL): Promise<Response> => {
      requested.push(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      return Promise.reject(new Error("network disabled"));
    };
    const original = globalThis.fetch;
    globalThis.fetch = blockedFetch;
    try {
      const { container } = render(
        <ArchitectureCanvas graph={withRouting(await loadGoldenGraph())} layout={deterministicLayout} />,
      );
      await screen.findByText("igw-fixture");
      const sources = [...container.querySelectorAll("img")].map((image) => image.getAttribute("src") ?? "");

      expect(sources.length).toBeGreaterThan(0);
      expect(sources.every((source) => source.startsWith(awsIconBase))).toBe(true);
      expect(requested).toEqual([]);
    } finally {
      globalThis.fetch = original;
    }
  });

  test("shows an accessible error when layout fails", async () => {
    render(<ArchitectureCanvas graph={await loadGoldenGraph()} layout={() => Promise.reject(new Error("elk"))} />);
    expect((await screen.findByRole("alert")).textContent).toContain("Unable to lay out the diagram");
  });
});

describe("VPC ID and CIDR on the canvas", () => {
  const vpcWith = async (name: string, attrs: Node["attrs"]): Promise<{ graph: Graph; id: string }> => {
    const graph = await loadGoldenGraph();
    const vpc = graph.nodes.find((node) => node.type === "ec2:vpc");
    if (vpc === undefined) {
      throw new Error("golden graph lacks a VPC");
    }
    return {
      id: vpc.id,
      graph: graphSchema.parse({ ...graph, nodes: graph.nodes.map((node) => (node.id === vpc.id ? { ...node, name, attrs } : node)) }),
    };
  };

  test("puts the name, VPC ID, and CIDR on the VPC node and in its accessible name", async () => {
    const { graph, id } = await vpcWith("egis-vpc", { resourceId: "vpc-0abc123", cidr: "10.0.0.0/16" });
    const vpc = toFlowNodes(graph, await layoutNetworkGraph(graph, deterministicLayout)).find((node) => node.id === id);
    expect(vpc?.data.label).toBe("egis-vpc");
    expect(vpc?.data.resourceId).toBe("vpc-0abc123");
    expect(vpc?.data.cidr).toBe("10.0.0.0/16");
    expect(vpc?.ariaLabel).toBe("VPC egis-vpc, vpc-0abc123, 10.0.0.0/16");
  });

  test("does not repeat the ID when the VPC has no Name tag, and omits a missing CIDR", async () => {
    const { graph, id } = await vpcWith("vpc-0abc123", { resourceId: "vpc-0abc123" });
    const vpc = toFlowNodes(graph, await layoutNetworkGraph(graph, deterministicLayout)).find((node) => node.id === id);
    expect(vpc?.data.resourceId).toBeUndefined();
    expect(vpc?.data.cidr).toBeUndefined();
    expect(vpc?.ariaLabel).toBe("VPC vpc-0abc123");
  });

  test("renders the ID and CIDR in the VPC header, each only when known", async () => {
    const full = await vpcWith("egis-vpc", { resourceId: "vpc-0abc123", cidr: "10.0.0.0/16" });
    const { container, unmount } = render(<ArchitectureCanvas graph={full.graph} layout={deterministicLayout} />);
    await screen.findByText("egis-vpc");
    const header = container.querySelector(`[data-id="${full.id}"]`);
    expect(header?.querySelector(".diagram-container__id")?.textContent).toBe("vpc-0abc123");
    expect(header?.querySelector(".diagram-container__id")?.getAttribute("title")).toBe("vpc-0abc123");
    expect(header?.querySelector(".diagram-container__cidr")?.textContent).toBe("10.0.0.0/16");
    unmount();
    const bare = await vpcWith("vpc-0abc123", { resourceId: "vpc-0abc123" });
    const second = render(<ArchitectureCanvas graph={bare.graph} layout={deterministicLayout} />);
    await screen.findByText("vpc-0abc123");
    const bareNode = second.container.querySelector(`[data-id="${bare.id}"]`);
    expect(bareNode?.querySelector(".diagram-container__id")).toBeNull();
    expect(bareNode?.querySelector(".diagram-container__cidr")).toBeNull();
  });
});

describe("Name tag only on the canvas", () => {
  const sentinelTags = (): Record<string, string> =>
    Object.fromEntries([...Array(45).keys()].map((i) => [`SENTINEL-KEY-${i}`, `SENTINEL-VALUE-${i}`]));

  const taggedGraph = async (): Promise<{ graph: Graph; named: Node; bare: Node }> => {
    const graph = await loadGoldenGraph();
    const subnet = graph.nodes.find((node) => node.type === "ec2:subnet");
    const vpc = graph.nodes.find((node) => node.type === "ec2:vpc");
    if (subnet === undefined || vpc === undefined) {
      throw new Error("golden graph lacks a VPC and subnet");
    }
    const prefix = "arn:aws-us-gov:ec2:us-gov-west-1:111122223333:instance/";
    const named: Node = {
      ...resource(`${prefix}i-named`, "ec2:instance", subnet.id, { resourceId: "i-named" }),
      name: "web-named",
      tags: { ...sentinelTags(), Name: "web-named" },
      tagReadState: "known",
    };
    const bare: Node = {
      ...resource(`${prefix}i-0fallback`, "ec2:instance", subnet.id, { resourceId: "i-0fallback" }),
      tags: sentinelTags(),
      tagReadState: "known",
    };
    const nodes = graph.nodes.map((node) =>
      node.id === vpc.id || node.id === subnet.id ? { ...node, tags: { ...sentinelTags(), Name: node.name } } : node,
    );
    return { graph: graphSchema.parse({ nodes: [...nodes, named, bare], edges: [] }), named, bare };
  };

  test("flow model data and accessible names carry the Name tag or resource ID and no other tag", async () => {
    const { graph, named, bare } = await taggedGraph();
    const nodes = toFlowNodes(graph, await layoutNetworkGraph(graph, deterministicLayout));
    const byId = new Map(nodes.map((node) => [node.id, node]));
    expect(byId.get(named.id)?.data.label).toBe("web-named");
    expect(byId.get(named.id)?.ariaLabel).toContain("web-named");
    expect(byId.get(bare.id)?.data.label).toBe("i-0fallback");
    expect(byId.get(bare.id)?.ariaLabel).toContain("i-0fallback");
    const text = JSON.stringify(nodes.map((node) => [node.data, node.ariaLabel]));
    for (const [key, value] of Object.entries(sentinelTags())) {
      expect(text).not.toContain(key);
      expect(text).not.toContain(value);
    }
  });

  test("the rendered canvas shows no tag text", async () => {
    const { graph } = await taggedGraph();
    const { container } = render(<ArchitectureCanvas graph={graph} layout={deterministicLayout} />);
    await screen.findByText("web-named");
    expect(container.innerHTML).not.toContain("SENTINEL");
  });
});
