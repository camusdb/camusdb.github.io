import MDXComponents from '@theme-original/MDXComponents';
import {ArchDiagram, ReplicaRing} from '@site/src/components/Diagrams';
import Screenshot from '@site/src/components/Screenshot';

// Components available in every .md/.mdx file without an import.
export default {
  ...MDXComponents,
  ArchDiagram,
  ReplicaRing,
  Screenshot,
};
