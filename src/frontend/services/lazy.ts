import { lazy, type ComponentType, type LazyExoticComponent } from "react";

/** The props a component accepts. */
type PropsOf<C> = C extends ComponentType<infer P> ? P : never;

/** React.lazy for modules with named exports: lazyNamed(() => import("./pages/Home"), "Home"). Keeps the component's prop types. */
export function lazyNamed<K extends string, M extends Record<K, ComponentType<PropsOf<M[K]>>>>(load: () => Promise<M>, name: K): LazyExoticComponent<ComponentType<PropsOf<M[K]>>> {
  return lazy(async () => ({ default: (await load())[name] }));
}
