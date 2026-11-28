# Roles and permissions

Three roles. At Checkpoint 1 there is no login yet, so everyone is a visitor
and the one endpoint that exists, `GET /jobs`, is open to all. The rest of
this document is the plan.

| Role | Can | Can't |
| --- | --- | --- |
| **Visitor** — anyone not logged in | Browse jobs and skills. Register. Log in. | Have a profile, see a skill gap, or have study plans. Change anything. Open a real-time connection. |
| **User** — logged in, `role: "user"` | Everything a visitor can. Read and update their own profile (current job, skills they have). See their skill gap for any job. Request study plans, and read and update **their own** plans and learning tasks. Receive real-time events about their own plans. | Read or change another user's profile, plans or generation tasks. Add, edit or remove jobs and skills. Change their own role. |
| **Admin** — logged in, `role: "admin"` | Everything a user can, for their own account. Add, edit and remove jobs and skills. | Read or change another user's profile, plans or generation tasks. Being an admin gives control of the catalog, not access to people's data. |

## How a role is decided

- A request with no token, or with one that is invalid or expired, is a visitor.
- Otherwise the role is the `role` stored on the user's document in the
  `users` collection. The server reads it from the token it issued at log-in.
- Everyone who registers becomes a `user`. There is no endpoint that grants
  `admin`: admins are created directly in the database (the seed script
  creates one for local development). So a user cannot promote themselves.

## The rules the server enforces

The client hides what a role can't use, but that is for convenience. Every
rule below is checked on the server, on every request.

1. **Logged in or not.** Endpoints that need an account answer `401` to a
   visitor.
2. **Admin only.** Endpoints that change jobs or skills answer `403` to a
   logged-in user who is not an admin.
3. **Owner only.** A profile, plan or generation task belongs to one user.
   The server never takes the owner from the request: it uses the user id in
   the token. `/users/me` and `GET /plans` therefore can only ever return the
   caller's own data.
4. **Someone else's plan or generation task** answers `404`, the same as one
   that doesn't exist, so that ids can't be used to find out what other users
   have. This applies to admins too.
5. **Real-time** follows the same ownership rule: a socket must present a
   valid token, and receives only the events about its own user's plans
   (see [`realtime.md`](realtime.md)).

Which role may call each endpoint is listed in [`endpoints.md`](endpoints.md).
