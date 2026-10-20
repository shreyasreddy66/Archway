// jsdom lacks the layout APIs React Flow measures with; these stubs follow the
// React Flow testing guide so nodes render with their explicit dimensions.
class ResizeObserverStub {
  private readonly callback: ResizeObserverCallback;

  public constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }

  public observe(target: Element): void {
    const contentRect = { x: 0, y: 0, width: 800, height: 600, top: 0, left: 0, right: 800, bottom: 600 };
    this.callback([{ target, contentRect } as unknown as ResizeObserverEntry], this);
  }

  public unobserve(): void {
    // Nothing to release.
  }

  public disconnect(): void {
    // Nothing to release.
  }
}

class DOMMatrixReadOnlyStub {
  public readonly m22: number;

  public constructor(transform?: string) {
    const scale = /scale\(([1-9.])\)/u.exec(transform ?? "")?.[1];
    this.m22 = scale === undefined ? 1 : Number(scale);
  }
}

export const installReactFlowEnvironment = (): void => {
  globalThis.ResizeObserver = ResizeObserverStub;
  (globalThis as { DOMMatrixReadOnly?: unknown }).DOMMatrixReadOnly = DOMMatrixReadOnlyStub;
  Object.defineProperties(HTMLElement.prototype, {
    offsetHeight: { configurable: true, get: () => 600 },
    offsetWidth: { configurable: true, get: () => 800 },
  });
  (SVGElement.prototype as SVGElement & { getBBox?: () => DOMRect }).getBBox = () =>
    ({ x: 0, y: 0, width: 0, height: 0 }) as DOMRect;
};
