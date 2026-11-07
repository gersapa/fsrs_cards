import type { TagOut } from "@fsrs-cards/api-client";

/**
 * A `Parent::Child` tag tree over the flat tag list, shared by the Browse
 * filter sidebar and the Decks sidebar. Counts are note counts: `own` carries
 * the exact tag and `total` rolls up every descendant.
 */
export interface TagTreeNode {
  segment: string;
  path: string;
  /** Notes carrying this exact tag. */
  own: number;
  /** This tag plus every descendant tag. */
  total: number;
  children: TagTreeNode[];
}

/** Build a `Parent::Child` tree from the flat tag list. */
export function buildTagTree(tags: TagOut[]): TagTreeNode[] {
  const roots: TagTreeNode[] = [];
  for (const tag of tags) {
    let level = roots;
    let path = "";
    const parts = tag.name.split("::");
    parts.forEach((segment, index) => {
      path = index === 0 ? segment : `${path}::${segment}`;
      let node = level.find((candidate) => candidate.segment === segment);
      if (!node) {
        node = { segment, path, own: 0, total: 0, children: [] };
        level.push(node);
        level.sort((left, right) => left.segment.localeCompare(right.segment));
      }
      if (index === parts.length - 1) {
        node.own += tag.note_count;
      }
      level = node.children;
    });
  }
  const accumulate = (node: TagTreeNode): number => {
    node.total =
      node.own + node.children.reduce((sum, child) => sum + accumulate(child), 0);
    return node.total;
  };
  roots.forEach(accumulate);
  return roots;
}
