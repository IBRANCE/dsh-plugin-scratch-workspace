window.__ModuleLoader__.load({
	id: "dsh-plugin-no-workspace",
	factory: () => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		//#region dsh-plugin-no-workspace: new sessions default to "no workspace"
		/**
		 * New sessions default to "no workspace" for the Web GUI.
		 *
		 * The shipped New Session entry points — the sidebar button, the brand row,
		 * the title-bar control, and the Cmd/Ctrl+N command — all reach
		 * `uiWorkspace.startSession()` with no arguments. This plugin overrides that
		 * one call: such a call creates a fresh scratch directory and opens a
		 * Session there, so the user chooses nothing and the directory picker never
		 * appears.
		 *
		 * A Session still carries a real cwd — DSH Sessions require one — and the
		 * directory is still registered as a Workspace, because a Session with no
		 * Workspace registration opens on the "Choose workspace" hero, which has no
		 * composer. The registration is expired once it has sat idle for a TTL (see
		 * the sweep), so the sidebar does not accumulate scratch groups forever.
		 *
		 * Calls that name a Workspace (the "+" on a Workspace row) or pass options
		 * (a preset, an initial prompt, a schedule) keep the shipped behaviour: they
		 * are not "a plain New Session".
		 */
		/** Log prefix, kept out of every other namespace. */
		const LOG_PREFIX = "dsh-no-workspace";
		/** Startup global the Host half publishes before any plugin runs. */
		const BOOT_GLOBAL = "__DSH_NO_WORKSPACE_ROOT__";
		/** Startup global the Host half publishes only when the deployment overrides the idle age. */
		const TTL_GLOBAL = "__DSH_NO_WORKSPACE_TTL_OVERRIDE_MS__";
		/** Browser-local memory of a root the operator chose by hand. */
		const ROOT_KEY = "dsh-no-workspace:root";
		/** Browser-local list of every root a scratch directory was created under. */
		const ROOTS_KEY = "dsh-no-workspace:roots";
		/** Separator used only for display; the Host creates the directory. */
		const PATH_SEPARATOR = "/";
		/** Idle age at which a scratch Workspace is expired: one hour. */
		const TTL_MS = 60 * 60 * 1000;
		/** How often a page left open re-checks for expired scratch Workspaces. */
		const SWEEP_INTERVAL_MS = 30 * 60 * 1000;
		/** The exact directory name this plugin generates: `s-<time36>-<rand36>`. */
		const SCRATCH_NAME = /^s-[0-9a-z]+-[0-9a-z]+$/;
		/** Cleanup mount that does nothing, for a composition without the services. */
		const NO_CLEANUP = { sweep: () => Promise.resolve(), dispose: () => {} };
		/** Marks this plugin's `startSession` wrapper and records the method it wrapped. */
		const WRAPPED = Symbol.for("dsh-plugin-no-workspace:wrapped");

		/** Message text carried by a failure, whatever shape it arrives in. */
		function messageOf(error) {
			if (error === null || typeof error !== "object") return String(error);
			if (typeof error.message === "string") return error.message;
			const nested = error.rpcError;
			if (nested !== null && typeof nested === "object" && typeof nested.message === "string") return nested.message;
			return String(error);
		}

		/** One collision-free scratch directory name, safe as a single path segment. */
		function scratchName(now) {
			const stamp = now.toString(36);
			const suffix = Math.random().toString(36).slice(2, 8);
			return `s-${stamp}-${suffix}`;
		}

		/** The Host-resolved scratch root, or undefined when it was not published. */
		function bootRoot() {
			try {
				const value = window[BOOT_GLOBAL];
				return typeof value === "string" && value !== "" ? value : undefined;
			} catch (error) {
				return undefined;
			}
		}

		/** A root the operator chose by hand in this browser, if any. */
		function rememberedRoot() {
			try {
				const value = localStorage.getItem(ROOT_KEY);
				return value === null || value === "" ? undefined : value;
			} catch (error) {
				return undefined;
			}
		}

		/** The root the next New Session will use: the Host's, else a remembered choice. */
		function currentRoot() {
			return bootRoot() ?? rememberedRoot();
		}

		/** Remember a hand-picked root for this browser. */
		function rememberRoot(root) {
			try {
				localStorage.setItem(ROOT_KEY, root);
			} catch (error) {
				// A browser that refuses storage still works for this session; the next
				// New Session simply asks for the folder again.
			}
		}

		/**
		 * Every root this browser has created a scratch directory under.
		 *
		 * The published root is not stable across a deployment's life: a page loaded
		 * before the Host global existed, a hand-picked folder, or a changed
		 * `$DSH_SCRATCH_ROOT` all mint directories under a different root. A
		 * Workspace is only expired by prefix, so the roots themselves must be
		 * remembered or the directories created under an older root can never match.
		 *
		 * @returns the recorded roots, oldest first, deduplicated by the setter.
		 */
		function recordedRoots() {
			try {
				const raw = localStorage.getItem(ROOTS_KEY);
				if (raw === null || raw === "") return [];
				const parsed = JSON.parse(raw);
				return Array.isArray(parsed) ? parsed.filter((value) => typeof value === "string" && value !== "") : [];
			} catch (error) {
				return [];
			}
		}

		/**
		 * Record the root a scratch directory is about to be created under.
		 *
		 * Bounded to the most recent roots: a browser that outlives many roots does
		 * not need to keep every one, and the oldest are the least likely to still
		 * hold an unexpired scratch Workspace.
		 *
		 * @param root - the absolute root that received a scratch directory.
		 */
		function rememberScratchRoot(root) {
			const roots = recordedRoots();
			if (roots.includes(root)) return;
			try {
				localStorage.setItem(ROOTS_KEY, JSON.stringify([...roots, root].slice(-20)));
			} catch (error) {
				// Without storage the current page still sweeps the published root.
			}
		}

		/**
		 * Every root a scratch Workspace of this browser may live under.
		 *
		 * The sweep must not key off one root: bootRoot() wins over rememberedRoot()
		 * on every later page load, so a root used only in the fallback would
		 * otherwise be write-only.
		 *
		 * @returns the distinct non-empty roots, in priority order.
		 */
		function knownRoots() {
			const roots = [bootRoot(), rememberedRoot(), ...recordedRoots()];
			return [...new Set(roots.filter((root) => typeof root === "string" && root !== ""))];
		}

		/**
		 * The expiration TTL this page uses.
		 *
		 * The Host publishes an override only when the deployment sets
		 * `DSH_SCRATCH_TTL_MS`; a page without one keeps the one-hour default, which
		 * lives here because this is where the sweep runs.
		 *
		 * @returns the idle age in milliseconds.
		 */
		function ttlOf() {
			try {
				const value = window[TTL_GLOBAL];
				if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
			} catch (error) {
				// A page without the global keeps the default.
			}
			return TTL_MS;
		}

		/**
		 * Whether a Workspace path is one of this plugin's scratch directories.
		 *
		 * Both halves matter: the path must sit directly under the scratch root, and
		 * its single segment must have the shape this plugin generates. A real
		 * project that merely lives under a shared scratch root is therefore never
		 * mistaken for one of ours.
		 *
		 * @param workspacePath - the canonical path stored on the Workspace.
		 * @param root - the scratch root this page resolved.
		 * @returns whether the sweep may consider this Workspace disposable.
		 */
		function isScratchPath(workspacePath, root) {
			if (typeof workspacePath !== "string" || typeof root !== "string" || root === "") return false;
			const prefix = root.endsWith(PATH_SEPARATOR) ? root : root + PATH_SEPARATOR;
			if (!workspacePath.startsWith(prefix)) return false;
			const name = workspacePath.slice(prefix.length);
			return !name.includes(PATH_SEPARATOR) && SCRATCH_NAME.test(name);
		}

		/**
		 * Newest activity stamp among a Workspace's Sessions, in epoch ms.
		 *
		 * A Session's list `updatedAt` is `max(createdAt, lastPromptAt)` on the Host,
		 * so this reads as "created but never prompted since" as much as "last
		 * prompted". `undefined` means undeterminable: the sweep then leaves the
		 * Workspace alone rather than assuming it is old.
		 *
		 * @param workspace - Workspace projection carrying `sessionIds`.
		 * @param byId - Session list summaries by Session id.
		 * @returns the newest stamp, or undefined when nothing can be dated.
		 */
		function lastActivityOf(workspace, byId) {
			let newest = 0;
			for (const id of workspace.sessionIds) {
				const updatedAt = byId[id]?.updatedAt;
				if (typeof updatedAt === "number" && updatedAt > newest) newest = updatedAt;
			}
			if (newest > 0) return newest;
			const stamped = Date.parse(workspace.updatedAt ?? workspace.createdAt ?? "");
			return Number.isFinite(stamped) ? stamped : undefined;
		}

		/** A deletion that lost a race with another tab or window is not a failure. */
		function isUnknownWorkspace(error) {
			return messageOf(error).includes("workspace/not-found");
		}

		/**
		 * Resolve the scratch root.
		 *
		 * The Host normally publishes it at startup, so no interaction happens. The
		 * OS folder chooser is only the fallback for a page that never received that
		 * value, and one hand-picked folder is remembered per browser.
		 *
		 * @param ui - the `uiWorkspace` Client service.
		 * @returns the root, or undefined when the operator cancelled.
		 */
		async function resolveRoot(ui) {
			const known = currentRoot();
			if (known !== undefined) return known;
			if (ui === undefined || typeof ui.pickDirectory !== "function") return undefined;
			const picked = await ui.pickDirectory();
			if (picked === null || picked === undefined || picked === "") return undefined;
			rememberRoot(picked);
			return picked;
		}

		/**
		 * Mount the expired-scratch sweep.
		 *
		 * The action is "remove the Workspace registration", never "delete a
		 * directory": that is the only cleanup DSH supports without destroying
		 * history, and it is exactly what moves the Sessions to Ungrouped. The sweep
		 * runs when the Workspace baseline first lands, on every later Workspace or
		 * Session list change, on an interval for a page left open, and after every
		 * New Session. It is inert when a composition does not mount these services.
		 *
		 * @param ctx - Client Cordis context carrying the declared services.
		 * @returns the sweep handle and its disposer, both owned by the caller.
		 */
		function startCleanup(ctx) {
			const workspaces = ctx.get("workspaces");
			const sessions = ctx.get("sessions");
			const sessionList = sessions === undefined ? undefined : sessions.list;
			if (workspaces === undefined || typeof workspaces.delete !== "function") return NO_CLEANUP;
			if (workspaces.list === undefined || typeof workspaces.list.getSnapshot !== "function") return NO_CLEANUP;
			if (sessionList === undefined || typeof sessionList.getSnapshot !== "function") return NO_CLEANUP;

			let disposed = false;
			let running = false;

			/** Remove every expired scratch Workspace registration, one at a time. */
			async function sweep() {
				if (disposed || running) return;
				const roots = knownRoots();
				if (roots.length === 0) return;
				const list = workspaces.list.getSnapshot();
				// Before the stream baseline lands the projection is empty or stale, and
				// an empty list would look like "nothing to do" rather than "not yet".
				if (list === undefined || list.state !== "idle" || list.phase !== "ready") return;
				const sessionSnapshot = sessionList.getSnapshot();
				if (sessionSnapshot === undefined || sessionSnapshot.phase !== "ready") return;
				const byId = sessionSnapshot.byId ?? {};
				// The Session the main panel shows is the one retained by `mainView`;
				// the list snapshot names no "current" field of its own.
				const current = (sessionSnapshot.ids ?? []).find((id) => (byId[id]?.retainedBy?.mainView ?? 0) > 0);
				const ttl = ttlOf();
				const now = Date.now();
				const expired = [];
				for (const workspace of list.items ?? []) {
					if (!roots.some((root) => isScratchPath(workspace.path, root))) continue;
					// The Workspace the operator is looking at stays, and so does one with
					// an Agent still working in it.
					if (current !== undefined && workspace.sessionIds.includes(current)) continue;
					if (workspace.sessionIds.some((id) => byId[id]?.running === true)) continue;
					const lastActive = lastActivityOf(workspace, byId);
					if (lastActive === undefined || now - lastActive < ttl) continue;
					expired.push(workspace);
				}
				if (expired.length === 0) return;
				running = true;
				try {
					for (const workspace of expired) {
						if (disposed) return;
						try {
							await workspaces.delete(workspace.workspaceId);
						} catch (error) {
							// Cleanup must never disturb the page, and another tab may simply
							// have removed the same registration first.
							if (!isUnknownWorkspace(error)) console.warn(`${LOG_PREFIX}: could not remove the expired scratch workspace "${workspace.workspaceId}": ${messageOf(error)}`);
						}
					}
				} finally {
					running = false;
				}
			}

			const listeners = [];
			const attempt = () => {
				void sweep();
			};
			if (typeof workspaces.list.subscribe === "function") listeners.push(workspaces.list.subscribe(attempt));
			if (typeof sessionList.subscribe === "function") listeners.push(sessionList.subscribe(attempt));
			const timer = setInterval(attempt, SWEEP_INTERVAL_MS);
			attempt();
			return {
				sweep,
				dispose() {
					disposed = true;
					clearInterval(timer);
					for (const off of listeners) {
						try {
							off();
						} catch (error) {
							// A store that already dropped the listener needs no teardown.
						}
					}
				},
			};
		}

		/**
		 * One call's materialized plugin.
		 *
		 * @param ctx - Client Cordis context carrying the declared services.
		 */
		function apply(ctx) {
			/** Replaced by the mounted sweep; the inert default keeps clicks safe. */
			let cleanup = NO_CLEANUP;
			/** True while one New Session click is materializing its scratch Session. */
			let pending = false;

			/**
			 * Create one scratch Session and open it.
			 *
			 * `sessions.create` runs before the Workspace registration because it is
			 * the primitive that ensures the directory exists — a Workspace can only
			 * be registered over an existing directory. The Workspace flow then opens
			 * the blank Session at that path, which is also the only way a Session
			 * becomes a Workspace member; the Host attaches membership on a
			 * Workspace-keyed creation.
			 *
			 * @param ui - the `uiWorkspace` Client service.
			 * @param original - the shipped `startSession`, used as a fallback.
			 */
			async function startScratch(ui, original) {
				if (pending) return;
				pending = true;
				try {
					const root = await resolveRoot(ui);
					// The operator cancelled the directory chooser: nothing to open.
					if (root === undefined) return;
					const sessions = ctx.get("sessions");
					const workspaces = ctx.get("workspaces");
					if (sessions === undefined || typeof sessions.create !== "function"
						|| workspaces === undefined || typeof workspaces.create !== "function") {
						throw new Error("the session or workspace service is not ready");
					}
					const cwd = `${root}${PATH_SEPARATOR}${scratchName(Date.now())}`;
					// `sessions.create` creates the directory recursively and gives the
					// Session a real cwd, both on the Host; a Workspace can only be
					// registered over a directory that already exists.
					await sessions.create({ cwd });
					// Record the root this directory lives under before a later page load can
					// publish a different one and make the directory unmatchable.
					rememberScratchRoot(root);
					// The registration is what puts a composer on screen; it is also what
					// the sweep later expires so the sidebar does not grow forever.
					const workspace = await workspaces.create({ path: cwd });
					// The shipped Workspace flow creates the blank Session this click
					// opens, which is also how the Session becomes a Workspace member.
					await ui.openWorkspace(workspace.workspaceId);
					// A click is a good moment to collect older leftovers. The Workspace
					// this click just created is seconds old, so the sweep cannot match it.
					void cleanup.sweep();
				} catch (error) {
					console.error(`${LOG_PREFIX}: could not start a scratch session: ${messageOf(error)}`);
					// Keep New Session working even when the scratch root cannot be used:
					// fall back to the shipped current/most-recent Workspace behaviour.
					try {
						original.call(ui);
					} catch (fallbackError) {
						console.error(`${LOG_PREFIX}: the shipped new-session fallback also failed: ${messageOf(fallbackError)}`);
					}
				} finally {
					pending = false;
				}
			}

			/**
			 * Make the shipped New Session action default to a scratch Session.
			 *
			 * The service method is the one seam every entry point shares: the
			 * sidebar button, the brand row, the title-bar control, and the Cmd/Ctrl+N
			 * command each call it with no arguments. Workspace-specific creation and
			 * option-carrying callers are passed through unchanged.
			 *
			 * @returns the disposer that restores the shipped method.
			 */
			function installNewSessionDefault() {
				const ui = ctx.get("uiWorkspace");
				if (ui === undefined || typeof ui.startSession !== "function") return;
				// A reload can apply the new instance before the old one disposes; start
				// from the method the previous wrapper recorded rather than from it.
				const previous = ui.startSession;
				const original = previous[WRAPPED] ?? previous;
				const patched = function (workspaceId, options) {
					if (workspaceId !== undefined || options !== undefined) {
						return original.call(ui, workspaceId, options);
					}
					void startScratch(ui, original);
				};
				Object.defineProperty(patched, WRAPPED, { value: original });
				ui.startSession = patched;
				return () => {
					if (ui.startSession === patched) ui.startSession = original;
				};
			}

			ctx.effect(installNewSessionDefault, "dsh-plugin-no-workspace: New Session default");

			ctx.effect(() => {
				cleanup = startCleanup(ctx);
				return () => {
					cleanup.dispose();
					cleanup = NO_CLEANUP;
				};
			}, "dsh-plugin-no-workspace: expired scratch sweep");
		}

		exports.apply = apply;
		exports.inject = ["sessions", "uiWorkspace", "workspaces"];
		exports.TTL_MS = TTL_MS;
		exports.SWEEP_INTERVAL_MS = SWEEP_INTERVAL_MS;
		return module.exports;
	}
});
