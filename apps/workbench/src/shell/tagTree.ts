import type { TagOut } from "@fsrs-cards/api-client";

/**
 * A `Parent::Child` tag tree over the flat tag list, shared by the Browse
 * filter sidebar and the Decks sidebar. Counts are note counts: `own` carries
 * the exact tag and `total` rolls up every descendant.
 *
 * The full collection is always included. The builder keeps a child index per
 * level and sorts each level once, so a library with thousands of tags is
 * built in roughly linear time instead of sorting after every insertion.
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

interface LevelIndex {
  nodes: TagTreeNode[];
  bySegment: Map<string, TagTreeNode>;
}

function newLevel(nodes: TagTreeNode[] = []): LevelIndex {
  return { nodes, bySegment: new Map() };
}

/** Build a `Parent::Child` tree from the flat tag list. */
export function buildTagTree(tags: TagOut[]): TagTreeNode[] {
  const roots = newLevel();
  const childLevels = new WeakMap<TagTreeNode, LevelIndex>();

  for (const tag of tags) {
    const parts = tag.name.split("::");
    let level = roots;
    let path = "";

    parts.forEach((segment, index) => {
      path = index === 0 ? segment : `${path}::${segment}`;
      let node = level.bySegment.get(segment);
      if (!node) {
        node = { segment, path, own: 0, total: 0, children: [] };
        level.bySegment.set(segment, node);
        level.nodes.push(node);
      }
      if (index === parts.length - 1) {
        node.own += tag.note_count;
      }
      if (index < parts.length - 1) {
        let children = childLevels.get(node);
        if (!children) {
          children = newLevel(node.children);
          childLevels.set(node, children);
        }
        level = children;
      }
    });
  }

  const sortAndAccumulate = (level: LevelIndex): number => {
    level.nodes.sort((left, right) => left.segment.localeCompare(right.segment));
    for (const node of level.nodes) {
      const children = childLevels.get(node);
      const childTotal = children ? sortAndAccumulate(children) : 0;
      node.total = node.own + childTotal;
    }
    return level.nodes.reduce((sum, node) => sum + node.total, 0);
  };
  sortAndAccumulate(roots);
  return roots.nodes;
}
