// Vite's inline worker import (the worker is bundled into the page, so a single-file build still has it).
declare module "*?worker&inline" {
  const WorkerCtor: { new (): Worker };
  export default WorkerCtor;
}
