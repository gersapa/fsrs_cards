export interface DeckTreeNode {
  segment: string;
  path: string;
  children: DeckTreeNode[];
}

/** Build a `Parent::Child` tree from deck paths. */
export function buildDeckTree(paths: string[]): DeckTreeNode[] {
  const roots: DeckTreeNode[] = [];
  for (const path of paths) {
    let level = roots;
    let prefix = "";
    path.split("::").forEach((segment, index) => {
      prefix = index === 0 ? segment : `${prefix}::${segment}`;
      let node = level.find((candidate) => candidate.segment === segment);
      if (!node) {
        node = { segment, path: prefix, children: [] };
        level.push(node);
        level.sort((left, right) => left.segment.localeCompare(right.segment));
      }
      level = node.children;
    });
  }
  return roots;
}
