import assert from "node:assert/strict";
import test from "node:test";
import {
    cleanAuthorDisplayName,
    coAuthorsFor,
    isAuthorPrioritized,
    matchAuthors,
    matchEntries,
    PALETTE_CAPS,
    type Author,
    type Entry,
} from "../src/lib/search-index";

const AUTHORS: Author[] = [
    {
        id: "gh:daira",
        name: "Daira-Emma Hopwood",
        github: "daira",
        avatar: "/avatars/daira.jpg",
        total: 69,
        haystack: "daira-emma hopwood daira @daira",
    },
    {
        id: "gh:str4d",
        name: "Jack Grigg",
        github: "str4d",
        avatar: "/avatars/str4d.png",
        total: 32,
        haystack: "jack grigg str4d @str4d",
    },
    {
        id: "gh:amiller",
        name: "Andrew Miller",
        github: "amiller",
        avatar: "/avatars/amiller.jpg",
        total: 2,
        haystack: "andrew miller andrew miller (@amiller on zcash forums) amiller @amiller",
    },
];

const AUTHORS_BY_ID = new Map(AUTHORS.map((a) => [a.id, a]));

const ENTRIES: Entry[] = [
    {
        group: "zips",
        href: "/zip/224/",
        number: "224",
        icon: "file",
        lead: "224",
        title: "Orchard Shielded Protocol",
        hint: "Final",
        authorIds: ["gh:daira", "gh:str4d"],
        titleHaystack: "zip 224 zip-224 orchard shielded protocol",
        haystack: "zip 224 zip-224 orchard shielded protocol daira-emma hopwood daira @daira jack grigg str4d @str4d",
    },
    {
        group: "zips",
        href: "/zip/211/",
        number: "211",
        icon: "file",
        lead: "211",
        title: "Disabling Addition of New Value to the Sprout Chain Value Pool",
        hint: "Final",
        authorIds: ["gh:daira"],
        titleHaystack: "zip 211 zip-211 disabling addition of new value to the sprout chain value pool",
        haystack: "zip 211 zip-211 disabling addition of new value to the sprout chain value pool daira-emma hopwood daira @daira",
    },
    {
        group: "zips",
        href: "/zip/1004/",
        number: "1004",
        icon: "file",
        lead: "1004",
        title: "Miner-Directed Dev Fund",
        hint: "Withdrawn",
        authorIds: ["gh:amiller"],
        titleHaystack: "zip 1004 zip-1004 miner-directed dev fund",
        haystack: "zip 1004 zip-1004 miner-directed dev fund andrew miller amiller @amiller",
    },
];

test("cleanAuthorDisplayName strips email, parenthetical annotations, and leading @", () => {
    assert.equal(cleanAuthorDisplayName("Andrew Miller (@amiller on zcash forums)"), "Andrew Miller");
    assert.equal(cleanAuthorDisplayName("Andrew Miller <socrates1024@gmail.com>"), "Andrew Miller");
    assert.equal(cleanAuthorDisplayName("Blake Benthall (emersonian) <e@emersonbenthall.com>"), "Blake Benthall");
    assert.equal(cleanAuthorDisplayName("Sean Bowe (Tachyon Group) <ewillbefull@gmail.com>"), "Sean Bowe");
    assert.equal(cleanAuthorDisplayName("@lex-node (zcash forums)"), "lex-node");
});

test("isAuthorPrioritized promotes authors only on @ prefix or exact name or handle match", () => {
    const partial = matchAuthors(AUTHORS, "dai", 3);
    assert.equal(partial.length, 1);
    assert.equal(isAuthorPrioritized("dai", partial), false);

    const exactHandle = matchAuthors(AUTHORS, "daira", 3);
    assert.equal(isAuthorPrioritized("daira", exactHandle), true);

    const exactName = matchAuthors(AUTHORS, "Andrew Miller", 3);
    assert.equal(isAuthorPrioritized("Andrew Miller", exactName), true);

    const atPrefix = matchAuthors(AUTHORS, "@d", 3);
    assert.equal(isAuthorPrioritized("@d", atPrefix), true);

    const bareAt = matchAuthors(AUTHORS, "@", 3);
    assert.equal(bareAt.length, 3);
    assert.equal(isAuthorPrioritized("@", bareAt), true);
});

test("matchEntries intersects multiple chained authors and coAuthorsFor narrows remaining authors", () => {
    assert.deepEqual(
        matchEntries(ENTRIES, "", PALETTE_CAPS, ["gh:daira"]).map((e) => e.href),
        ["/zip/224/", "/zip/211/"]
    );
    assert.deepEqual(
        matchEntries(ENTRIES, "", PALETTE_CAPS, ["gh:daira", "gh:str4d"]).map((e) => e.href),
        ["/zip/224/"]
    );
    assert.deepEqual(
        matchEntries(ENTRIES, "orchard", PALETTE_CAPS, ["gh:daira", "gh:amiller"]),
        []
    );
    const co = coAuthorsFor(ENTRIES, AUTHORS_BY_ID, ["gh:daira"]);
    assert.deepEqual(
        co.map((a) => ({ id: a.id, total: a.total })),
        [{ id: "gh:str4d", total: 1 }]
    );
});
