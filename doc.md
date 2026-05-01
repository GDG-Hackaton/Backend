# ReUnite API Documentation

> **Base URL:** `https://reunite-api-v1.onrender.com`  
> **Collection:** ReUnite (Postman v2.1.0)  
> **Authentication:** Bearer JWT token — pass as `Authorization: Bearer {{authToken}}` on protected endpoints.

---

## Table of Contents

1. [Wanted](#wanted)
   - [Browse Posts](#browse-posts)
   - [Get Post By Id](#get-post-by-id)
   - [Generate Share Link](#generate-share-link)
   - [Get Success Stories](#get-success-stories)
   - [Get Featured Stories](#get-featured-stories)
   - [Like Story](#like-story)
   - [Get Impact Stats](#get-impact-stats)
   - [Get Public Profile](#get-public-profile)
   - [Create Profile](#create-profile)
   - [Upload Avatar](#upload-avatar)
   - [Upload Identity Photo](#upload-identity-photo)
   - [Get Profile](#get-profile)
   - [Update Profile](#update-profile)
2. [Auth](#auth)
   - [Register](#register)
   - [Login](#login)
   - [Forgot Password](#forgot-password)
   - [Logout](#logout)
3. [Cases](#cases)
   - [Create Case](#create-case)
   - [Get All Cases](#get-all-cases)
   - [Get Case By Id](#get-case-by-id)
   - [Get Stats](#get-stats)
   - [Search](#search)
   - [Get High Priority](#get-high-priority)
   - [Get Pending (Admin)](#get-pending-admin)
   - [Update Case](#update-case)
   - [Resolve Case](#resolve-case)

---

## Wanted

The **Wanted** module powers the public-facing missing persons experience — browsing posts, sharing cases, celebrating reunions through success stories, surfacing platform impact statistics, and managing searcher profiles.

---

### Browse Posts

`GET /api/wanted/posts`

Returns a paginated list of wanted/missing persons posts publicly available on the platform.

**Authentication:** Not required — public endpoint.

**Query Parameters:**

| Name | Type | Required | Default | Description |
|------|------|----------|---------|-------------|
| `page` | integer | No | `1` | Page number (1-indexed). |
| `limit` | integer | No | `10` | Number of posts per page. |

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "posts": [
      {
        "_id": "69eef351ce51be1e25e3cd09",
        "title": "Missing person...",
        "description": "...",
        "images": ["..."],
        "createdAt": "2024-..."
      }
    ],
    "page": 1,
    "limit": 10,
    "total": 42
  }
}
```

**Errors:** `400` Invalid `page` or `limit` · `500` Server error.

---

### Get Post By Id

`GET /api/wanted/posts/:id`

Fetches the full details of a single wanted post by its unique ID.

**Authentication:** Not required — publicly accessible.

**Path Parameters:**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `id` | string (MongoDB ObjectId) | Yes | Unique identifier of the wanted post. Example: `69eef351ce51be1e25e3cd09`. |

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "_id": "69eef351ce51be1e25e3cd09",
    "title": "...",
    "description": "...",
    "images": ["..."],
    "lastSeenLocation": "...",
    "createdBy": { "_id": "...", "realName": "..." },
    "createdAt": "2024-..."
  }
}
```

**Errors:** `400` Malformed or invalid `id` · `404` Post not found · `500` Server error.

---

### Generate Share Link

`POST /api/wanted/posts/:id/share`

Generates a shareable URL for a specific wanted post so it can be distributed across social channels.

**Authentication:** Bearer token required.

**Path Parameters:**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `id` | string (MongoDB ObjectId) | Yes | ID of the post to share. Example: `69eef351ce51be1e25e3cd09`. |

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "shareUrl": "https://reunite.app/wanted/69eef351ce51be1e25e3cd09?ref=...",
    "postId": "69eef351ce51be1e25e3cd09"
  }
}
```

**Errors:** `401` Missing or invalid token · `404` Post not found · `500` Failed to generate share link.

---

### Get Success Stories

`GET /api/wanted/stories`

Returns a paginated list of reunion and success stories contributed by the community.

**Authentication:** Not required — public.

**Query Parameters:**

| Name | Type | Required | Default | Description |
|------|------|----------|---------|-------------|
| `page` | integer | No | `1` | Page number (1-indexed). |
| `limit` | integer | No | `10` | Number of stories per page. |

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "stories": [
      {
        "_id": "69ef10e4acf86e4ea0b0ae19",
        "title": "Reunited after 3 years",
        "body": "...",
        "likes": 42,
        "featured": false,
        "createdAt": "2024-..."
      }
    ],
    "page": 1,
    "limit": 10,
    "total": 18
  }
}
```

**Errors:** `400` Invalid pagination parameters · `500` Server error.

---

### Get Featured Stories

`GET /api/wanted/stories/featured`

Returns the curated list of featured success stories highlighted by the platform.

**Authentication:** Not required — public.

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "_id": "69ef10e4acf86e4ea0b0ae19",
      "title": "...",
      "body": "...",
      "likes": 120,
      "featured": true
    }
  ]
}
```

**Errors:** `500` Server error while fetching featured stories.

---

### Like Story

`POST /api/wanted/stories/:id/like`

Adds a "like" to a specific success story, attributed and de-duplicated per authenticated user.

**Authentication:** Bearer token required.

**Path Parameters:**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `id` | string (MongoDB ObjectId) | Yes | ID of the story to like. Example: `69ef10e4acf86e4ea0b0ae19`. |

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "storyId": "69ef10e4acf86e4ea0b0ae19",
    "likes": 43,
    "likedByUser": true
  }
}
```

**Errors:** `401` Missing or invalid token · `404` Story not found · `409` Already liked by this user · `500` Server error.

---

### Get Impact Stats

`GET /api/wanted/impact-stats`

Returns aggregate platform statistics summarising the Wanted module's impact (posts, reunions, active users).

**Authentication:** Not required — public.

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "totalPosts": 1240,
    "totalReunions": 312,
    "activeUsers": 8700,
    "storiesShared": 540
  }
}
```

**Errors:** `500` Server error while computing stats.

---

### Get Public Profile

`GET /api/wanted/profile/:id`

Fetches the publicly viewable profile of a user by their profile ID (sensitive contact fields may be redacted).

**Authentication:** Not required — public view. (Bearer token accepted but optional.)

**Path Parameters:**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `id` | string (MongoDB ObjectId) | Yes | ID of the profile to retrieve. Example: `69ef6ce210e3bf411b43f07b`. |

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "_id": "69ef6ce210e3bf411b43f07b",
    "realName": "Joseph Hassen",
    "relationship": "family_member",
    "connectionCity": "Addis",
    "avatar": "https://.../avatar.png"
  }
}
```

**Errors:** `400` Invalid `id` format · `404` Profile not found · `500` Server error.

---

### Create Profile

`POST /api/wanted/profile`

Creates the authenticated user's Wanted-module profile, used when interacting with wanted posts and stories.

**Authentication:** Bearer token required.

**Request Body (`application/json`):**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `realName` | string | Yes | User's real full name. |
| `relationship` | string | Yes | Relationship to the people being searched for (e.g. `family_member`). |
| `contactInfo` | object | Yes | Contact information object. |
| `contactInfo.phone` | string | Yes | Phone number. |
| `contactInfo.email` | string | Yes | Email address. |
| `connectionCity` | string | Yes | City where the user is based / connected to the case. |

```json
{
  "realName": "John Hassen",
  "relationship": "family_member",
  "contactInfo": {
    "phone": "0947665151",
    "email": "yosefchaka85@gmail.com"
  },
  "connectionCity": "Addis"
}
```

**Example Response `201 Created`:**
```json
{
  "success": true,
  "data": {
    "_id": "69ef6ce210e3bf411b43f07b",
    "realName": "Joseph Hassen",
    "relationship": "family_member",
    "contactInfo": { "phone": "0947665151", "email": "josephhassen41@gmail.com" },
    "connectionCity": "Addis"
  }
}
```

**Errors:** `400` Missing or invalid fields · `401` Missing or invalid token · `409` Profile already exists for this user · `500` Server error.

---

### Upload Avatar

`POST /api/wanted/profile/avatar`

Uploads or replaces the authenticated user's profile avatar image.

**Authentication:** Bearer token required.

**Request Body:** `multipart/form-data`

| Form Field | Type | Required | Description |
|------------|------|----------|-------------|
| `avatar` | file | Yes | Image file (JPG/PNG) to use as the avatar. |

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "avatar": "https://cdn.reunite.app/avatars/<user>.png"
  }
}
```

**Errors:** `400` Missing file or unsupported file type · `401` Missing or invalid token · `413` File too large · `500` Upload failed.

---

### Upload Identity Photo

`POST /api/wanted/profile/identity-photo`

Uploads an identity verification photo for the authenticated user's Wanted profile.

**Authentication:** Bearer token required.

**Request Body:** `multipart/form-data`

| Form Field | Type | Required | Description |
|------------|------|----------|-------------|
| `identityPhoto` | file | Yes | Photo of an identity document used to verify the user. |

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "identityPhoto": "https://cdn.reunite.app/identity/<user>.png",
    "verificationStatus": "pending"
  }
}
```

**Errors:** `400` Missing file or unsupported file type · `401` Missing or invalid token · `413` File too large · `500` Upload failed.

---

### Get Profile

`GET /api/wanted/profile`

Returns the authenticated user's own Wanted-module profile.

**Authentication:** Bearer token required.

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "_id": "69ef6ce210e3bf411b43f07b",
    "realName": "Joseph Hassen",
    "relationship": "family_member",
    "contactInfo": {
      "phone": "0947665151",
      "email": "josephhassen41@gmail.com"
    },
    "connectionCity": "Addis",
    "avatar": "https://.../avatar.png",
    "identityPhoto": "https://.../identity.png"
  }
}
```

**Errors:** `401` Missing or invalid token · `404` No profile exists for this user yet (call `POST /profile` first) · `500` Server error.

---

### Update Profile

`PUT /api/wanted/profile`

Updates the authenticated user's Wanted-module profile fields (all fields are optional).

**Authentication:** Bearer token required.

**Request Body (`application/json`):**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `realName` | string | No | Updated real name. |
| `relationship` | string | No | Relationship tag (e.g. `family_member`). |
| `contactInfo` | object | No | Contact information object. |
| `contactInfo.phone` | string | No | Phone number. |
| `contactInfo.email` | string | No | Email address. |
| `connectionCity` | string | No | City of connection. |

```json
{
  "realName": "Joseph Hassen",
  "relationship": "family_member",
  "contactInfo": {
    "phone": "0947665151",
    "email": "josephhassen41@gmail.com"
  },
  "connectionCity": "Addis"
}
```

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "_id": "69ef6ce210e3bf411b43f07b",
    "realName": "Joseph Hassen",
    "relationship": "family_member",
    "contactInfo": { "phone": "0947665151", "email": "josephhassen41@gmail.com" },
    "connectionCity": "Addis"
  }
}
```

**Errors:** `400` Invalid fields or values · `401` Missing or invalid token · `404` Profile not found · `500` Server error.

---

## Auth

Handles user registration, authentication, session management, and password recovery.

---

### Register

`POST /api/auth/register`

Creates a new user account with name, email, phone, and password.

**Authentication:** Not required.

**Request Body (`application/json`):**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | Yes | User's full name. |
| `email` | string | Yes | User's email address. |
| `phone` | string | Yes | User's phone number. |
| `password` | string | Yes | Account password. |

```json
{
  "name": "Joseph Hassen",
  "email": "yosefchaka85@gmail.com",
  "phone": "0704665151",
  "password": "reunite12345"
}
```

**Example Response `201 Created`:**
```json
{
  "success": true,
  "data": {
    "user": {
      "_id": "69f3bb567c90d82420f3b3ae",
      "name": "Joseph Hassen",
      "email": "yosefchaka85@gmail.com",
      "role": "user"
    },
    "token": "eyJhbGci..."
  }
}
```

**Errors:** `400` Missing or invalid fields · `409` Email already registered · `500` Server error.

---

### Login

`POST /api/auth/login`

Authenticates an existing user and returns a JWT access token.

**Authentication:** Not required.

**Request Body (`application/json`):**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `email` | string | Yes | Registered email address. |
| `password` | string | Yes | Account password. |

```json
{
  "email": "josephhassen41@gmail.com",
  "password": "reunite1234"
}
```

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": {
      "_id": "69f3bb567c90d82420f3b3ae",
      "name": "Joseph Hassen",
      "email": "josephhassen41@gmail.com",
      "role": "user"
    }
  }
}
```

**Errors:** `400` Missing fields · `401` Invalid email or password · `500` Server error.

---

### Forgot Password

`POST /api/auth/forgot-password`

Sends a password reset link to the provided email address.

**Authentication:** Not required.

**Request Body (`application/json`):**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `email` | string | Yes | Email address associated with the account. |

```json
{
  "email": "yosefchaka85@gmail.com"
}
```

**Example Response `200 OK`:**
```json
{
  "success": true,
  "message": "Password reset link sent to your email."
}
```

**Errors:** `400` Missing or invalid email · `404` No account found with this email · `500` Server error.

---

### Logout

`POST /api/auth/logout`

Invalidates the authenticated user's current session / token.

**Authentication:** Bearer token required.

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "message": "Logged out successfully."
}
```

**Errors:** `401` Missing or invalid token · `500` Server error.

---

## Cases

Manages internal missing person cases — creation, retrieval, searching, and status updates. All endpoints in this module require authentication.

---

### Create Case

`POST /api/cases`

Creates a new missing person case with person details, last known location, and priority level.

**Authentication:** Bearer token required.

**Request Body (`application/json`):**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `person.name` | string | Yes | Full name of the missing person. |
| `person.age` | integer | Yes | Age of the missing person. |
| `person.gender` | string | Yes | Gender (e.g. `male`, `female`). |
| `person.description` | string | Yes | Physical description or clothing details. |
| `lastSeen.address` | string | Yes | Last known address. |
| `lastSeen.timestamp` | string (ISO 8601) | Yes | Date and time last seen. |
| `lastSeen.coordinates` | array [lat, lng] | Yes | Geographic coordinates of last sighting. |
| `priority` | string | Yes | Priority level: `low`, `medium`, or `high`. |

```json
{
  "person": {
    "name": "John Doe",
    "age": 25,
    "gender": "male",
    "description": "Wearing blue shirt and jeans"
  },
  "lastSeen": {
    "address": "123 Main St, City",
    "timestamp": "2024-01-01T12:00:00Z",
    "coordinates": [40.7128, -74.0060]
  },
  "priority": "high"
}
```

**Example Response `201 Created`:**
```json
{
  "success": true,
  "data": {
    "_id": "69f3cc3f70bc7da0c4b4d10b",
    "person": { "name": "John Doe", "age": 25, "gender": "male" },
    "lastSeen": { "address": "123 Main St, City" },
    "priority": "high",
    "status": "open",
    "createdAt": "2024-01-01T12:00:00Z"
  }
}
```

**Errors:** `400` Missing or invalid fields · `401` Missing or invalid token · `500` Server error.

---

### Get All Cases

`GET /api/cases`

Retrieves all cases accessible to the authenticated user.

**Authentication:** Bearer token required.

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "_id": "69f3cc3f70bc7da0c4b4d10b",
      "person": { "name": "John Doe" },
      "status": "open",
      "priority": "high",
      "createdAt": "2024-01-01T12:00:00Z"
    }
  ]
}
```

**Errors:** `401` Missing or invalid token · `500` Server error.

---

### Get Case By Id

`GET /api/cases/:id`

Retrieves the full details of a single case by its ID.

**Authentication:** Bearer token required.

**Path Parameters:**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `id` | string (MongoDB ObjectId) | Yes | ID of the case. Example: `69f3cc3f70bc7da0c4b4d10b`. |

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "_id": "69f3cc3f70bc7da0c4b4d10b",
    "person": {
      "name": "John Doe",
      "age": 25,
      "gender": "male",
      "description": "Wearing blue shirt and jeans"
    },
    "lastSeen": {
      "address": "123 Main St, City",
      "timestamp": "2024-01-01T12:00:00Z",
      "coordinates": [40.7128, -74.0060]
    },
    "priority": "high",
    "status": "open"
  }
}
```

**Errors:** `400` Invalid `id` · `401` Missing or invalid token · `404` Case not found · `500` Server error.

---

### Get Stats

`GET /api/cases/stats`

Returns aggregate statistics for all cases (totals by status, priority, etc.).

**Authentication:** Bearer token required.

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "total": 134,
    "open": 98,
    "resolved": 30,
    "closed": 6,
    "highPriority": 22,
    "mediumPriority": 55,
    "lowPriority": 57
  }
}
```

**Errors:** `401` Missing or invalid token · `500` Server error.

---

### Search

`GET /api/cases/search`

Searches cases by a keyword query matched against person name or description.

**Authentication:** Bearer token required.

**Query Parameters:**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `q` | string | Yes | Search keyword. Example: `John`. |

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "_id": "69f3cc3f70bc7da0c4b4d10b",
      "person": { "name": "John Doe" },
      "status": "open",
      "priority": "high"
    }
  ]
}
```

**Errors:** `400` Missing `q` parameter · `401` Missing or invalid token · `500` Server error.

---

### Get High Priority

`GET /api/cases/high-priority`

Returns only cases flagged as high priority.

**Authentication:** Bearer token required.

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "_id": "69f3cc3f70bc7da0c4b4d10b",
      "person": { "name": "John Doe" },
      "priority": "high",
      "status": "open"
    }
  ]
}
```

**Errors:** `401` Missing or invalid token · `500` Server error.

---

### Get Pending (Admin)

`GET /api/cases`

Retrieves cases pending review — intended for admin use to surface unverified or unactioned cases.

**Authentication:** Bearer token required (admin role).

**Request Body:** None

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": [
    {
      "_id": "69f3cc3f70bc7da0c4b4d10b",
      "person": { "name": "John Doe" },
      "status": "pending",
      "priority": "high"
    }
  ]
}
```

**Errors:** `401` Missing or invalid token · `403` Insufficient permissions · `500` Server error.

---

### Update Case

`PUT /api/cases/:id`

Updates fields on an existing case (admin only).

**Authentication:** Bearer token required (admin role).

**Path Parameters:**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `id` | string (MongoDB ObjectId) | Yes | ID of the case to update. Example: `69f3cc3f70bc7da0c4b4d10b`. |

**Request Body (`application/json`):**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `status` | string | No | New status value (e.g. `resolved`, `open`, `closed`). |

```json
{
  "status": "resolved"
}
```

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "_id": "69f3cc3f70bc7da0c4b4d10b",
    "status": "resolved",
    "updatedAt": "2024-01-02T10:00:00Z"
  }
}
```

**Errors:** `400` Invalid fields · `401` Missing or invalid token · `403` Insufficient permissions · `404` Case not found · `500` Server error.

---

### Resolve Case

`PATCH /api/cases/:id/resolve`

Marks a specific case as resolved (admin only).

**Authentication:** Bearer token required (admin role).

**Path Parameters:**

| Name | Type | Required | Description |
|------|------|----------|-------------|
| `id` | string (MongoDB ObjectId) | Yes | ID of the case to resolve. Example: `69f3bf1b7c90d82420f3b73c`. |

**Request Body (`application/json`):**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `status` | string | Yes | Must be `"resolved"`. |

```json
{
  "status": "resolved"
}
```

**Example Response `200 OK`:**
```json
{
  "success": true,
  "data": {
    "_id": "69f3bf1b7c90d82420f3b73c",
    "status": "resolved",
    "resolvedAt": "2024-01-02T10:00:00Z"
  }
}
```

**Errors:** `400` Invalid body · `401` Missing or invalid token · `403` Insufficient permissions · `404` Case not found · `500` Server error.

---

*Documentation generated from the ReUnite Postman Collection — `v2.1.0` · Postman ID `da7e6a34-7013-4ffe-beb4-fc2f497a7b36`*