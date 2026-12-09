import { readOffsetPage } from '../providers/shared/pagination.reader';
import assert from 'node:assert/strict';
import { it } from 'node:test';

it('retains an upstream total across pages that omit the count', async () => {
    const requested: number[] = [];
    const result = await readOffsetPage({
        offset: 1,
        limit: 3,
        pageSize: 2,
        fetchPage: async (page) => {
            requested.push(page);
            return page === 0 ? { items: ['A', 'B'], total: 4 } : { items: ['C', 'D'] };
        },
    });

    assert.deepEqual(requested, [0, 1]);
    assert.deepEqual(result, { items: ['B', 'C', 'D'], offset: 1, limit: 3, total: 4, hasNext: false });
});

it('stops on an empty page and retains the last observed item boundary', async () => {
    const result = await readOffsetPage({
        offset: 3,
        limit: 2,
        pageSize: 2,
        fetchPage: async (page) => ({ items: page === 1 ? ['C', 'D'] : [] }),
    });

    assert.deepEqual(result, { items: ['D'], offset: 3, limit: 2, total: 4, hasNext: false });
});

it('stops at a short page even when the provider advertises more pages', async () => {
    const requested: number[] = [];
    const result = await readOffsetPage({
        offset: 0,
        limit: 3,
        pageSize: 2,
        fetchPage: async (page) => {
            requested.push(page);
            return { items: ['A'], hasNext: true };
        },
    });

    assert.deepEqual(requested, [0]);
    assert.deepEqual(result, { items: ['A'], offset: 0, limit: 3, total: 1, hasNext: false });
});

it('reports more items when part of the provider’s final page remains unread', async () => {
    const result = await readOffsetPage({
        offset: 0,
        limit: 1,
        pageSize: 2,
        fetchPage: async () => ({ items: ['A', 'B'], hasNext: false }),
    });

    assert.deepEqual(result, { items: ['A'], offset: 0, limit: 1, total: 2, hasNext: true });
});
