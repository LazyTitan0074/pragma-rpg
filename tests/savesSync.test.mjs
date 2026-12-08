// Teste pentru planificatorul de sincronizare a salvărilor (lib/savesSync.js).
// Acoperă ambele direcții, formatul mixt de timestampuri (ISO vs epoch ms),
// cazul-cheie al campaniei blocate pe versiune veche și intrările corupte.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planSync, recordTime } from "../lib/savesSync.ts";

const T0 = 1755900000000;
const iso = (ms) => new Date(ms).toISOString();

test("planSync pe liste goale nu planifică nimic", () => {
  assert.deepEqual(planSync([], []), { toPush: [], toFetch: [], toDeleteLocally: [] });
});

test("campania doar locală se urcă; cea doar pe server se trage", () => {
  const { toPush, toFetch } = planSync(
    [{ id: "a", updatedAt: iso(T0) }],
    [{ id: "b", updatedAt: T0 }]
  );
  assert.equal(toPush.length, 1);
  assert.equal(toPush[0].id, "a");
  assert.equal(toFetch.length, 1);
  assert.equal(toFetch[0].id, "b");
});

test("serverul mai nou decât copia locală → fetch (bug-ul versiunii vechi blocate)", () => {
  const { toPush, toFetch } = planSync(
    [{ id: "x", updatedAt: iso(T0) }],
    [{ id: "x", updatedAt: T0 + 5000 }]
  );
  assert.deepEqual(toPush.map((i) => i.id), []);
  assert.deepEqual(toFetch.map((i) => i.id), ["x"]);
});

test("copia locală mai nouă decât serverul → push, fără fetch", () => {
  const { toPush, toFetch } = planSync(
    [{ id: "x", updatedAt: iso(T0 + 9000) }],
    [{ id: "x", updatedAt: T0 + 1000 }]
  );
  assert.deepEqual(toPush.map((i) => i.id), ["x"]);
  assert.deepEqual(toFetch.map((i) => i.id), []);
});

test("timestampuri egale → zero trafic (fără churn inutil)", () => {
  const { toPush, toFetch } = planSync(
    [{ id: "x", updatedAt: iso(T0) }],
    [{ id: "x", updatedAt: T0 }]
  );
  assert.deepEqual(toPush.map((i) => i.id), []);
  assert.deepEqual(toFetch.map((i) => i.id), []);
});

test("mixt: două campanii sincronizate în direcții opuse simultan", () => {
  const { toPush, toFetch } = planSync(
    [
      { id: "veche-local", updatedAt: iso(T0) },
      { id: "noua-local", updatedAt: iso(T0 + 8000) },
    ],
    [
      { id: "veche-local", updatedAt: T0 + 4000 }, // serverul a avansat → fetch
      { id: "noua-local", updatedAt: T0 + 2000 }, // localul a avansat → push
      { id: "doar-server", updatedAt: T0 + 1000 },
    ]
  );
  assert.deepEqual(toPush.map((i) => i.id), ["noua-local"]);
  assert.deepEqual(toFetch.map((i) => i.id), ["veche-local", "doar-server"]);
});

test("intrările corupte sunt ignorate politicos", () => {
  const { toPush, toFetch } = planSync(
    [null, {}, { id: null, updatedAt: iso(T0) }],
    ["gunoi", 42, { updatedAt: T0 }]
  );
  assert.deepEqual(toPush, []);
  assert.deepEqual(toFetch, []);
});

test("recordTime acceptă ISO string, epoch ms și respinge gunoiul", () => {
  assert.equal(recordTime(iso(T0)), T0);
  assert.equal(recordTime(T0), T0);
  assert.equal(recordTime(undefined), 0);
  assert.equal(recordTime(null), 0);
  assert.equal(recordTime("nu-e-data"), 0);
});

// ── Tombstone-uri (23 aug 2026): ștergerile se propagă către device-urile offline ──

test("tombstone: campania ștersă pe alt device dispare local, nu se mai re-urcă", () => {
  const local = [{ id: "moarta", updatedAt: iso(T0) }, { id: "vieata", updatedAt: iso(T0 + 100) }];
  const server = [local[1]];
  const { toPush, toFetch, toDeleteLocally } = planSync(local, server, [
    { id: "moarta", deletedAt: T0 + 500 },
  ]);
  assert.deepEqual(toDeleteLocally.map((i) => i.id), ["moarta"]);
  assert.deepEqual(toPush.map((i) => i.id), []); // moarta NU se re-urcă
  assert.deepEqual(toFetch.map((i) => i.id), []);
});

test("editare locală mai NOUĂ decât ștergerea → câștigă intenția utilizatorului", () => {
  // copia locală a fost editată la T0+900, după mormântul de la T0+500
  const local = [{ id: "refacuta", title: "Refăcută conștient", updatedAt: iso(T0 + 900) }];
  const { toPush, toFetch, toDeleteLocally } = planSync(local, [], [
    { id: "refacuta", deletedAt: T0 + 500 },
  ]);
  assert.deepEqual(toDeleteLocally.map((i) => i.id), []);
  assert.deepEqual(toPush.map((i) => i.id), ["refacuta"]); // se re-urcă ca refacere
});

test("fără tombstone-uri → comportamentul istoric intact (regresie)", () => {
  const local = [{ id: "a", updatedAt: iso(T0) }];
  const r1 = planSync(local, []);
  assert.deepEqual(r1.toPush.map((i) => i.id), ["a"]);
  assert.deepEqual(r1.toDeleteLocally, []);
});
