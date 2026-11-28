# Endpoints

This file is the contract between the server, the client and the database
layer. When another document or a type file disagrees with it, this file wins
and the other one is fixed (see [Changes the rest of the repo needs](#changes-the-rest-of-the-repo-needs)).

**Built at Checkpoint 1:** `GET /jobs`, to be moved to `GET /api/jobs`. Every
other row is planned.

## Conventions

- **Every business endpoint lives under `/api`.** A path outside `/api` is not
  part of the API and answers 404. The Socket.IO connection keeps its own
  path (see [`realtime.md`](realtime.md)).
- Requests and responses are JSON. Dates are ISO 8601 strings in UTC.
- Logged-in requests send `Authorization: Bearer <token>`, the JWT returned by
  register or log-in.
- **Only these routes are public:** `POST /api/auth/register`,
  `POST /api/auth/login` and `GET /api/jobs`. Every other route answers 401
  without a valid token.
- A visitor is anyone with no token, or with an invalid or expired one.
- Roles are defined in [`roles.md`](roles.md); stored fields are in
  [`data-model.md`](data-model.md).

## 1. One name for each thing

The same concept has the same field name in the database, in the API and in
the client. There is no mapping layer, with one exception: the database's
`_id` is returned as `id`.

| Concept | Name everywhere | Decision |
| --- | --- | --- |
| A person's name | `name` | Register sends `name`, the `users` collection stores `name`, responses return `name`. **No conversion.** The database field currently called `displayName` is renamed to `name`. |
| The job a plan or profile aims at | `targetJobId` | On `plans` and on the profile. The database field currently called `jobId` on `plans` is renamed to `targetJobId`. The value is a `jobs._id` slug. |
| The job a person has today | `currentJobId` | On the profile only. A `jobs._id` slug or `null`. It replaces the free-text `currentRole`. |
| A job as a resource | `jobId` | Only in URLs (`/api/jobs/:jobId`). |
| Skills a job requires | request `requiredSkillIds`, response `requiredSkills` | Written as ids, read as `{ id, name }` pairs. The database field is `requiredSkills` (was `skills`). |
| Skills a person has | `skillIds` | Profile and database. |
| Prerequisites of a skill | request `prerequisiteIds`, detail response also `prerequisites` | Same pattern: ids in, `{ id, name }` pairs out on `GET /api/skills/:skillId`. |
| Role of an account | `role` | `"jobseeker"` or `"admin"`. Never `"user"`. |
| Primary key | DB `_id`, API `id` | The only renaming. |

Rule of thumb: `jobId` identifies a job; `targetJobId` and `currentJobId` are
references held by something a user owns, pointing at a job.

## 2. IDs

| Resource | Format in the database | Format in the API | Example |
| --- | --- | --- | --- |
| Skill | string slug, `_id` | string slug, `id` | `"pytorch"` |
| Job | string slug, `_id` | string slug, `id` | `"ai-engineer"` |
| User | MongoDB `ObjectId`, `_id` | 24-character hex string, `id` | `"660000000000000000000001"` |
| Plan | `ObjectId` | 24-character hex string | `"660000000000000000000001"` |
| Learning task | string, unique **within its plan** only, embedded (no collection) | string | `"task-3"` |

- **Clients never choose an id.** For a job or skill the server derives the
  slug from the `title` / `name` on creation: lowercase, every run of
  characters other than `a-z0-9` becomes one `-`, leading and trailing `-`
  removed, at most 64 characters (`^[a-z0-9]+(-[a-z0-9]+)*$`). A title that
  gives an empty slug is a 400; a slug that already exists is a 409. The slug
  never changes afterwards, even if the title is renamed.
- ObjectIds are never sent as objects: anywhere one is stored or referenced
  (`planId`, …) the API shows the 24-hex string.
- A path parameter that is not a valid slug or ObjectId is treated as "no such
  item": 404, not 400.
- The owner of a plan or profile is never taken from a request; it is the
  user id in the token.

## 3. Roles

| Role | Value | Can use |
| --- | --- | --- |
| Visitor | (not logged in) | register, log in, `GET /api/jobs` |
| Job seeker | `jobseeker` | their own profile, skill gaps, plans; read jobs and skills |
| Admin | `admin` | `/api/auth/me`; read jobs and skills; create, edit and delete jobs and skills |

- Everyone who registers is a `jobseeker`. `role` is never accepted in any
  request body; sending it is a 400.
- **An admin has no profile, skill gap or plans.** Those endpoints are
  job-seeker only and answer an admin with 403. Being an admin is control of
  the catalog, not access to people's data.
- In the tables below, "plan owner" means the logged-in job seeker whose id
  equals the plan's `userId`.

## 4. Statuses

### Learning task `status`

`todo` → `in_progress` → `done`. These three values are the only ones. Any
transition is allowed (a user may move a task back from `done` to `todo`).

### Plan `status` (generation state)

`generating` → `ready` | `failed`. Only the server changes it, never a
request.

| Status | `tasks` | `error` |
| --- | --- | --- |
| `generating` | `[]` | `null` |
| `ready` | the generated learning tasks | `null` |
| `failed` | `[]` | a message that is safe to show the user |

`POST /api/plans` creates the plan straight away with status `generating` and
no tasks; the server fills it in in the background and sets `ready` or
`failed`. There is no separate generation-task resource. The client learns
the outcome from the `plan:ready` / `plan:failed` event, or by reading the
plan again ([`realtime.md`](realtime.md)).

### How "finished learning" is expressed

Completion is **derived, never stored.** Plan responses carry

```json
"progress": { "total": 4, "done": 1, "percent": 25 }
```

`done` counts learning tasks with status `done`; `percent` is
`round(100 × done / total)`, and `0` when `total` is `0` (so always for a
`generating` or `failed` plan). A plan is finished learning when
`status === "ready"` and `total > 0 && done === total`. There is no plan
status `completed` or `archived`: a stored flag would have to be kept in step
with the tasks and could disagree with them.

## 5. What a request may contain

Controllers read a **whitelist of fields from `req.body`** and build the
database update from those fields only. `req.body` is never passed to a
database call, as the filter, the document or an `$set`.

- **Unknown fields are rejected, not ignored.** Any field not listed for the
  endpoint, including `id`, `_id`, `role`, `userId`, `passwordHash`,
  `createdAt`, `updatedAt`, `status` on a plan, and any field of a task other
  than `status`, makes the whole request a 400. Nothing is saved. `details`
  names each field: `{ "field": "role", "message": "Unknown field" }`.
  A client that sends `displayName` instead of `name` learns immediately.
- **Unknown query parameters are rejected the same way.** Only `search` on
  `GET /api/jobs` and `q` on `GET /api/skills` exist.
- The body must be a JSON object. Invalid JSON, an array or a string is a 400.
- Strings are trimmed; one that is empty after trimming is invalid. A wrong
  type (`"5"` for a number, `skillIds` not an array) is a 400; the server does
  not convert types.
- A `GET` or `DELETE` body is ignored.

### PATCH

Used by `PATCH /api/jobs/:jobId`, `PATCH /api/skills/:skillId` and
`PATCH /api/plans/:planId/tasks/:taskId`.

- Every field is optional, **but the body must contain at least one allowed
  field.** An empty object `{}` is a 400 ("Send at least one field"), not a
  successful no-op.
- **A field that is left out is unchanged.**
- **`null` is accepted only on a field listed as nullable, and means "clear
  it".** Everywhere else `null` is a 400. In `PATCH` the only nullable field
  is a job's `salary`.
- An empty array is a value, not "unchanged": `{ "requiredSkillIds": [] }`
  clears the list. Arrays are **replaced as a whole**, never merged.
  Duplicates are removed, keeping the first occurrence's position.
- A job's `requiredSkillIds` may not be empty after the change.

### PUT

Used only by `PUT /api/profile`, and it **replaces the whole profile:**

| Field | In the body | If it is missing | If it is `null` |
| --- | --- | --- | --- |
| `skillIds` | required (`[]` is fine) | 400 | 400 |
| `targetJobId` | required | 400 | 400 |
| `currentJobId` | optional | **cleared to `null`** (same as sending `null`) | cleared to `null` |

A missing field never means "keep the old value" in a `PUT`. A client that
wants to change one field sends `GET /api/profile`, edits, and sends the three
fields back.

### Field rules

| Field | Rule |
| --- | --- |
| `email` | valid address; trimmed and lowercased before it is stored or compared |
| `password` | string, 8–72 characters (72 is bcrypt's limit); never trimmed, never returned |
| `name` (user, skill) | 1–100 characters; a skill's name is unique, ignoring case |
| `title` (job) | 1–120 characters |
| `description` | 1–2000 characters |
| `salary` | non-negative integer, or `null` (not set). Optional on create. |
| `requiredSkillIds`, `prerequisiteIds`, `skillIds` | array of existing skill slugs, at most 100 entries |
| `targetJobId`, `currentJobId` | slug of an existing job |
| `timeframeWeeks` | see below |
| `search` (jobs), `q` (skills) | one string; after trimming and lowercasing at most 200 characters. Blank means no filter. Matches case-insensitively inside the job `title` / skill `name`. Repeating the parameter (`?search=a&search=b`) is a 400. |

An id that does not exist is reported as a 400 on the request field
(`{ "field": "requiredSkillIds", "message": "No such skill: foo" }`), not as a
404: the URL was fine, the body was not.

### `timeframeWeeks`

How many weeks the learner wants the plan to span.

- **Integer from 1 to 52.** `0`, negatives, decimals, strings and numbers
  above 52 are a 400.
- **Required** in `POST /api/plans`, no default.
- Stored on the plan; it cannot be changed afterwards.
- Every learning task's `week` is an integer from 1 to `timeframeWeeks`.

## 6. Order of checks

Every endpoint runs the same checks in the same order and stops at the first
failure. The order decides which status a caller sees.

| Step | Check | Failure |
| --- | --- | --- |
| 1 | The path matches a route | 404 `NOT_FOUND` |
| 2 | **Logged in:** token present, valid, unexpired (skipped on public routes) | 401 `UNAUTHENTICATED` |
| 3 | **Role:** the caller's `role` is allowed on this endpoint | 403 `FORBIDDEN` |
| 4 | **Ownership:** path parameters well-formed; the resource exists **and belongs to the caller** | 404 `NOT_FOUND` |
| 5 | **Input:** query, unknown fields, types, ranges, references to other resources | 400 `VALIDATION_ERROR` |
| 6 | **State:** conflict with current data (duplicate, still referenced) | 409 `CONFLICT` |

Consequences:

- **Role comes before ownership.** An admin on a job-seeker endpoint, or a
  job seeker on an admin endpoint, is a 403 whether or not the target exists.
  A 403 reveals nothing about the data.
- **Ownership comes before the body is validated.** Someone else's plan
  answers 404 even if the body is also wrong, so a bad body can never confirm
  that a plan exists.
- **Someone else's plan is a 404, never a 403,** the same as a plan that does
  not exist. Only job seekers can pass step 3 on plan endpoints, so this
  applies to every caller.
- Jobs and skills have no owner, so step 4 is just "does it exist".

## 7. Responses

| Case | Status | Body |
| --- | --- | --- |
| Read one | 200 | `{ "<resource>": { … } }`, e.g. `{ "job": { … } }` |
| Read many | 200 | `{ "<resources>": [ … ] }`, e.g. `{ "jobs": [ … ] }` |
| Created | 201 | `{ "<resource>": { … } }` |
| Accepted for background work | 202 | `{ "plan": { … } }` |
| Changed | 200 | the changed resource, as the endpoint row says |
| Deleted | 204 | no body |

- **Lists are always wrapped, never a bare array.** The key is the plural
  resource name: `jobs`, `skills`, `plans`. An empty list is `{ "jobs": [] }`
  with status 200, not 404. Wrapping lets us add `total` or paging fields
  later without breaking a client. There is no paging today. (`GET /api/jobs`
  is already built this way.)
- Lists are sorted: jobs by `title`, skills by `name` (A–Z); plans by
  `createdAt`, newest first.

### Account responses

Register and log-in return the same shape, so the client has one code path:

```json
{
  "token": "<JWT>",
  "user": { "id": "660000000000000000000001", "name": "Maya", "email": "maya@example.com", "role": "jobseeker" }
}
```

- Register: **201**. Log-in: **200**.
- `token` is at the top level, next to `user`. The server sets its expiry; an
  expired token is a 401 and the client logs in again.
- `GET /api/auth/me` returns `{ user }` with the same `user` object.
- The password and its hash are never returned.

### Shapes

```text
Skill          { id, name, prerequisiteIds[] }
SkillDetail    Skill + { prerequisites: [{ id, name }] }            // GET /api/skills/:skillId only
Job            { id, title, description, salary, requiredSkills: [{ id, name }] }   // salary: number | null
User           { id, name, email, role }
Profile        { currentJobId, skillIds[], targetJobId }            // currentJobId, targetJobId: string | null
LearningTask   { id, title, skillId, week, status }                 // status: todo | in_progress | done
Progress       { total, done, percent }
PlanSummary    { id, targetJobId, title, status, error, timeframeWeeks, progress, createdAt, updatedAt }
Plan           PlanSummary + { tasks: LearningTask[] }
```

- `Profile` fields are `null` / `[]` on a new account. `PUT` is the only way to
  set them, and it needs a non-null `targetJobId`, so `targetJobId` stays
  `null` until the first save.
- `title` on a plan is set by the server when it is created ("Plan for
  \<job title\>"); a request cannot set it.
- `GET /api/plans` returns `PlanSummary` items (no `tasks`).
  `GET /api/plans/:planId` returns the full `Plan`.

## 8. Errors

Every error, from every endpoint, including unknown routes and server
failures, has this one shape:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [
      { "field": "email", "message": "Must be a valid email address" },
      { "field": "role", "message": "Unknown field" }
    ]
  }
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `error.code` | string | Stable, machine-readable. **Clients branch on this**, never on `message`. |
| `error.message` | string | One sentence for a person. Wording may change. Safe to show. |
| `error.details` | `{ field, message }[]` | Optional. Present on `VALIDATION_ERROR` (one entry per problem; `field` is the body or query field) and on a `CONFLICT` from a delete (`field` names what still refers to the item). Absent otherwise. |

| HTTP | `code` | When |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Body not a JSON object; a field missing, unknown, of the wrong type or out of range; a bad query parameter; a referenced id does not exist; prerequisites would form a cycle; a `PATCH` body is empty |
| 401 | `UNAUTHENTICATED` | The route needs a login and the token is missing, invalid or expired |
| 401 | `INVALID_CREDENTIALS` | `POST /api/auth/login` with an unknown email or a wrong password. The same answer for both, so the endpoint cannot reveal which emails are registered. |
| 403 | `FORBIDDEN` | Logged in, but the endpoint is for the other role |
| 404 | `NOT_FOUND` | No such route, no such item, a malformed id, or a plan that belongs to someone else |
| 409 | `CONFLICT` | The email is registered; a skill name or generated slug is taken; an item is still referenced |
| 500 | `INTERNAL_ERROR` | Anything unexpected. The message is always `"Internal server error"`; details go to the server log. |

No other status codes are used (no 405, 422 or 429). `error` replaces the
current `{ "error": "message" }` string.

## 9. Deleting

Deleting is permanent (no soft delete) and answers **204**. A delete that
would leave a dangling reference is refused with **409 `CONFLICT`**, and
`details` lists what still points at the item. Nothing is cascaded: an admin
removes the references first.

| Delete | 409 when | `details` fields |
| --- | --- | --- |
| **Job** | any plan has it as `targetJobId`, or any profile has it as `targetJobId` or `currentJobId` | `plans`, `profiles` |
| **Skill** | a job's `requiredSkills`, a profile's `skillIds`, another skill's `prerequisiteIds`, or a plan's learning-task `skillId` still contains it | `jobs`, `profiles`, `skills`, `plans` |
| **Plan** | never. The owner may delete a plan in any status. | |

- **A plan that is still `generating` can be deleted.** There is no cancel:
  the background job keeps running, but when it finishes it only updates the
  plan if it still exists and is still `generating`. Finding none, it discards
  its result and sends no event. A plan stuck in `generating` can therefore
  always be removed.
- A `generating` plan counts as "a plan that targets the job", so it also
  blocks deleting that job.
- There is no endpoint to delete a user.

## 10. Endpoints

All paths start with `/api`. Responses that apply almost everywhere are not
repeated in each row: `401` on every non-public route, `403` where the "Who"
column excludes a role, `400` where there is a body, query or id in a body,
`404` where there is a path parameter, and `500` anywhere.

### Accounts

| Method | Path | Who can call it | Request | Response |
| --- | --- | --- | --- | --- |
| POST | /api/auth/register | anyone (no login) | `{ name, email, password }` | 201 `{ token, user }`; the new user has role `jobseeker`. 400 if invalid; 409 if the email is already used |
| POST | /api/auth/login | anyone (no login) | `{ email, password }` | 200 `{ token, user }`; 400 if a field is missing; 401 `INVALID_CREDENTIALS` |
| GET | /api/auth/me | jobseeker, admin | — | 200 `{ user }` (includes `role`) |

### Profile and skill gap

| Method | Path | Who can call it | Request | Response |
| --- | --- | --- | --- | --- |
| GET | /api/profile | jobseeker | — | 200 `{ profile }`; 403 if not a job seeker |
| PUT | /api/profile | jobseeker | `{ currentJobId?, skillIds, targetJobId }`, replacing the whole profile (section 5) | 200 `{ profile }`; 400 if invalid or an id is unknown; 403 if not a job seeker |
| GET | /api/jobs/:jobId/gap | jobseeker | — | 200 `{ have: [{ id, name }], missing: [{ id, name }] }`: the job's required skills split by whether the caller's `skillIds` contain them. A caller with no skills gets everything in `missing`. 403 if not a job seeker; 404 if the job isn't found |

### Jobs

| Method | Path | Who can call it | Request | Response |
| --- | --- | --- | --- | --- |
| GET | /api/jobs | anyone (no login) | optional `?search=UX` | 200 `{ jobs }` whose titles contain the term, case-insensitively; all jobs if `search` is omitted or blank; `{ "jobs": [] }` if none match. 400 if `search` is not a single string or exceeds 200 characters after trimming and lowercasing. **Built** without `search`, at `/jobs`. |
| GET | /api/jobs/:jobId | jobseeker, admin | — | 200 `{ job }` with its `requiredSkills`; 404 if not found |
| POST | /api/jobs | admin | `{ title, description, salary?, requiredSkillIds }` | 201 `{ job }`; 400 if invalid or a skill id is unknown; 403 if not admin; 409 if the slug derived from `title` exists |
| PATCH | /api/jobs/:jobId | admin | any of `{ title, description, salary, requiredSkillIds }`; `salary` may be `null` | 200 `{ job }`; 400 if invalid; 403 if not admin; 404 if not found |
| DELETE | /api/jobs/:jobId | admin | — | 204; 403 if not admin; 404 if not found; 409 if still referenced (section 9) |

### Skills

| Method | Path | Who can call it | Request | Response |
| --- | --- | --- | --- | --- |
| GET | /api/skills | jobseeker, admin | optional `?q=name` | 200 `{ skills }` whose names contain `q`, case-insensitively (used for autocomplete); all skills if `q` is omitted or blank. 400 under the same rules as `search`. |
| GET | /api/skills/:skillId | jobseeker, admin | — | 200 `{ skill }` (`SkillDetail`, with its prerequisites); 404 if not found |
| POST | /api/skills | admin | `{ name, prerequisiteIds? }` (omitted means `[]`) | 201 `{ skill }`; 400 if invalid or a prerequisite is unknown; 403 if not admin; 409 if the name already exists |
| PATCH | /api/skills/:skillId | admin | any of `{ name, prerequisiteIds }` | 200 `{ skill }`; renaming also updates the copy of the name inside jobs. 400 if invalid or the prerequisites would form a cycle (including a skill listing itself); 403 if not admin; 404 if not found; 409 if the name already exists |
| DELETE | /api/skills/:skillId | admin | — | 204; 403 if not admin; 404 if not found; 409 if still referenced (section 9) |

### Study plans

A plan belongs to the job seeker who requested it. Only job seekers can use
these endpoints; an admin gets 403.

| Method | Path | Who can call it | Request | Response |
| --- | --- | --- | --- | --- |
| POST | /api/plans | jobseeker | `{ targetJobId, timeframeWeeks }`, both required | 202 `{ plan }` with `status: "generating"`; the finished plan is pushed later as `plan:ready` or `plan:failed`. 400 if the target job is missing or unknown, or the timeframe is out of range; 403 if not a job seeker |
| GET | /api/plans | jobseeker | — | 200 `{ plans }` (`PlanSummary`), the caller's own only |
| GET | /api/plans/:planId | plan owner | — | 200 `{ plan }` with its tasks; 404 if not found or not theirs |
| DELETE | /api/plans/:planId | plan owner | — | 204; 404 if not found or not theirs. Allowed in any status (section 9). |
| PATCH | /api/plans/:planId/tasks/:taskId | plan owner | `{ status }`: `todo`, `in_progress` or `done` | 200 `{ task, progress }` with the updated learning task and the plan's `Progress`; also pushes `progress:updated`. 400 if the status is invalid or other fields are sent; 404 if the plan or task is not found or not theirs |

`:taskId` here is a learning task inside the plan. Generation is not a
separate resource: a plan's `status` is its generation state.

Real-time events are `plan:ready`, `plan:failed` and `progress:updated`,
sent to the plan's owner only; their payloads are in
[`realtime.md`](realtime.md).

## Open points

Where the file you gave us and the existing code disagree, the contract
follows the file. These are the places where that drops or changes data:

- **`industry` on jobs** is gone from the contract (the file has no such
  field), but the 25 seed jobs have one.
- **`category`, `difficulty` and `estimatedHours` on skills** are not in the
  file's request or response. They are not exposed; they stay in the seed
  data only if the plan generator still needs them.
- **`salary`** has no unit in the file. The contract stores a non-negative
  integer and does not say per year, month or currency.
- **Log-in** returns `{ token, user }`, not just a token, so register and
  log-in share one shape.
- **Lists** are `{ jobs: [...] }` and `{ skills: [...] }`. Where the file
  says `[]` it is read as `{ "jobs": [] }`.

## Changes the rest of the repo needs

Nothing outside this file has been changed yet.

| Where | Change |
| --- | --- |
| `server/src/app.ts`, `routes/` | Mount routers under `/api`; unknown paths answer the JSON 404 |
| `server/src/middleware/error-handler.ts` | Return `{ error: { code, message, details? } }` |
| `server/src/types/job.ts`, `data/jobs-seed.ts`, `controllers/`, `tests/`, `client/src/api/jobs.ts` | `skills` → `requiredSkills`; add `salary`; drop `industry`; use `/api/jobs` |
| `server/src/types/user.ts`, `data/users-seed.ts` | `UserRole = 'jobseeker' \| 'admin'`; `displayName` → `name`; `currentRole` → `currentJobId: string \| null`; add `targetJobId: string \| null` |
| `server/src/types/study-plan.ts`, `data/plans-seed.ts` | `LearningTaskStatus = 'todo' \| 'in_progress' \| 'done'`; `StudyPlanStatus = 'generating' \| 'ready' \| 'failed'`; `jobId` → `targetJobId`; add `timeframeWeeks`, `error` |
| `generation_tasks` collection | Not needed any more; remove it from the planned model |
| `docs/roles.md` | `user` → `jobseeker`; admins have no profile or plans; ownership rule points at section 6 |
| `docs/data-model.md`, `docs/database-guide.md` | The renames above; drop `generation_tasks` |
| `docs/realtime.md` | Events become `plan:ready { planId }`, `plan:failed { planId, error }`, `progress:updated { planId, taskId, status, progress }`; drop the generation-task flow |
| `docs/client.md` | `/api` paths, new routes and field names |
| Local database | Re-run `npm run seed` (or drop the dev database) after the type changes |
