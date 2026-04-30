# Reunite API Documentation

## Introduction

The **Reunite API** is a RESTful API for managing missing persons cases. It provides endpoints for user authentication and full lifecycle management of missing persons cases — from creation and search to resolution. This document serves as a comprehensive reference for developers integrating with the Reunite API.

---

## Base URL

```
https://reunite-api-v1.onrender.com
```

All endpoints are relative to this base URL.

---

## Authentication

The Reunite API uses **JWT (JSON Web Token)** Bearer token authentication for protected endpoints.

### How It Works

1. **Register** or **Login** to receive an `accessToken` and a `refreshToken`.
2. Include the `accessToken` in the `Authorization` header of every protected request:

```
Authorization: Bearer <your_access_token>
```

3. When the `accessToken` expires, use the **Refresh Token** endpoint to obtain a new one without re-authenticating.
4. Use the **Logout** endpoint to invalidate your session tokens.

> **Note:** Tokens are JWTs and should be stored securely. Never expose tokens in client-side code or version control.

---

## Auth Endpoints

### 1. Register

**`POST`** `/api/auth/register`

Registers a new user account with the provided credentials. Returns a confirmation upon successful registration.

**Authentication:** None required

#### Request Headers

| Header         | Value              |
| -------------- | ------------------ |
| `Content-Type` | `application/json` |

#### Request Body

```json
{
  "email": "eyob@gmail.com",
  "password": "123456",
  "role": "user"
}
```

| Field      | Type   | Required | Description                              |
| ---------- | ------ | -------- | ---------------------------------------- |
| `email`    | string | Yes      | The user's email address                 |
| `password` | string | Yes      | The user's chosen password               |
| `role`     | string | Yes      | Role of the user (e.g., `user`, `admin`) |

#### Response

Returns a confirmation message and the created user object upon successful registration.

---

### 2. Login

**`POST`** `/api/auth/login`

Authenticates a user with their credentials and returns access and refresh tokens upon success.

**Authentication:** None required

#### Request Headers

| Header         | Value              |
| -------------- | ------------------ |
| `Content-Type` | `application/json` |

#### Request Body

```json
{
  "email": "lelisa@gmail.com",
  "password": "123456",
  "role": "admin"
}
```

| Field      | Type   | Required | Description                              |
| ---------- | ------ | -------- | ---------------------------------------- |
| `email`    | string | Yes      | The user's registered email address      |
| `password` | string | Yes      | The user's password                      |
| `role`     | string | Yes      | Role of the user (e.g., `user`, `admin`) |

#### Response

Returns `accessToken` and `refreshToken` JWT strings.

```json
{
  "accessToken": "<JWT access token>",
  "refreshToken": "<JWT refresh token>"
}
```

---

### 3. Refresh Token

**`POST`** `/api/auth/refresh-token`

Issues a new access token using a valid refresh token. Use this to maintain an authenticated session without re-login.

**Authentication:** None required (refresh token passed in body)

#### Request Headers

| Header         | Value              |
| -------------- | ------------------ |
| `Content-Type` | `application/json` |

#### Request Body

```json
{
  "refreshToken": "<JWT refresh token>"
}
```

| Field          | Type   | Required | Description               |
| -------------- | ------ | -------- | ------------------------- |
| `refreshToken` | string | Yes      | A valid JWT refresh token |

#### Response

Returns a new `accessToken`.

```json
{
  "accessToken": "<new JWT access token>"
}
```

---

### 4. Logout

**`POST`** `/api/auth/logout`

Logs out the current user and invalidates their active session tokens.

**Authentication:** Bearer token required

#### Request Headers

| Header          | Value                        |
| --------------- | ---------------------------- |
| `Authorization` | `Bearer <your_access_token>` |

#### Request Body

None

#### Response

Returns a success message confirming the session has been invalidated.

---

### 5. Forgot Password

**`POST`** `/api/auth/forgot-password`

Initiates the password reset flow by sending a reset link to the user's registered email address.

**Authentication:** Bearer token required

#### Request Headers

| Header          | Value                        |
| --------------- | ---------------------------- |
| `Authorization` | `Bearer <your_access_token>` |
| `Content-Type`  | `application/json`           |

#### Request Body

```json
{
  "email": "eyobtilaye80@gmail.com"
}
```

| Field   | Type   | Required | Description                              |
| ------- | ------ | -------- | ---------------------------------------- |
| `email` | string | Yes      | The registered email address of the user |

#### Response

Returns a success message indicating the reset email has been sent.

---

## Cases Endpoints

### 1. Create Case

**`POST`** `/api/cases`

Creates a new missing persons case in the Reunite system.

**Authentication:** Bearer token required (authenticated user)

#### Request Headers

| Header          | Value                        |
| --------------- | ---------------------------- |
| `Authorization` | `Bearer <your_access_token>` |
| `Content-Type`  | `application/json`           |

#### Request Body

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
    "coordinates": [40.7128, -74.006]
  },
  "priority": "high"
}
```

| Field                  | Type   | Required | Description                                          |
| ---------------------- | ------ | -------- | ---------------------------------------------------- |
| `person.name`          | string | Yes      | Full name of the missing person                      |
| `person.age`           | number | Yes      | Age of the missing person                            |
| `person.gender`        | string | Yes      | Gender of the missing person                         |
| `person.description`   | string | No       | Physical description or notable characteristics      |
| `lastSeen.address`     | string | Yes      | Last known address or location                       |
| `lastSeen.timestamp`   | string | Yes      | ISO 8601 datetime of last sighting                   |
| `lastSeen.coordinates` | array  | No       | `[latitude, longitude]` coordinates of last sighting |
| `priority`             | string | Yes      | Priority level: `low`, `medium`, or `high`           |

#### Response

Returns the newly created case object with its assigned ID and initial status. The case may enter a `pending` state awaiting admin review.

> **Note:** Newly created cases may require admin approval before becoming publicly visible.

---

### 2. Get Cases

**`GET`** `/api/cases`

Retrieves a list of missing persons cases from the Reunite system.

**Authentication:** Bearer token optional (required for protected/unpublished cases)

#### Request Headers

| Header          | Value                                     |
| --------------- | ----------------------------------------- |
| `Authorization` | `Bearer <your_access_token>` _(optional)_ |

#### Query Parameters

| Parameter | Type   | Required | Description                |
| --------- | ------ | -------- | -------------------------- |
| `page`    | number | No       | Page number for pagination |
| `limit`   | number | No       | Number of results per page |
| `status`  | string | No       | Filter by case status      |

#### Response

Returns an array of case objects with name, status, priority, and submission date.

---

### 3. Get All Cases

**`GET`** `/api/cases/`

Retrieves all missing persons cases available in the Reunite system.

**Authentication:** Bearer token required

#### Request Headers

| Header          | Value                        |
| --------------- | ---------------------------- |
| `Authorization` | `Bearer <your_access_token>` |

#### Query Parameters

| Parameter  | Type   | Required | Description                |
| ---------- | ------ | -------- | -------------------------- |
| `page`     | number | No       | Page number for pagination |
| `limit`    | number | No       | Number of results per page |
| `status`   | string | No       | Filter by case status      |
| `priority` | string | No       | Filter by priority level   |

#### Response

Returns a complete list of case objects including name, status, priority, and timestamps.

---

### 4. Get Stats

**`GET`** `/api/cases/stats/`

Returns aggregate statistics about missing persons cases in the Reunite system.

**Authentication:** Bearer token required (admin or authorized users)

#### Request Headers

| Header          | Value                        |
| --------------- | ---------------------------- |
| `Authorization` | `Bearer <your_access_token>` |

#### Response

Returns a summary object with counts and breakdowns by:

- **Status:** open, resolved, pending
- **Priority level**
- **Time-based metrics**

> **Note:** This endpoint is intended for admin dashboards and authorized reporting tools.

---

### 5. Search Cases

**`GET`** `/api/cases/search`

Searches for missing persons cases by a keyword or name query.

**Authentication:** Bearer token required

#### Request Headers

| Header          | Value                        |
| --------------- | ---------------------------- |
| `Authorization` | `Bearer <your_access_token>` |

#### Query Parameters

| Parameter | Type   | Required | Description                                                                                              |
| --------- | ------ | -------- | -------------------------------------------------------------------------------------------------------- |
| `q`       | string | Yes      | Search term to match against case records (e.g., person name, location, description). Example: `?q=john` |

#### Response

Returns an array of case objects matching the search query.

---

### 6. Get High Priority Cases

**`GET`** `/api/cases/high-priority`

Retrieves all missing persons cases flagged as high priority.

**Authentication:** Bearer token required

#### Request Headers

| Header          | Value                        |
| --------------- | ---------------------------- |
| `Authorization` | `Bearer <your_access_token>` |

#### Response

Returns a list of case objects where `priority` is set to `high`.

---

### 7. Get Case by ID

**`GET`** `/api/cases/:id`

Retrieves the full details of a specific missing persons case by its unique ID.

**Authentication:** Bearer token required

#### Request Headers

| Header          | Value                        |
| --------------- | ---------------------------- |
| `Authorization` | `Bearer <your_access_token>` |

#### Path Parameters

| Parameter | Type   | Required | Description                                                                  |
| --------- | ------ | -------- | ---------------------------------------------------------------------------- |
| `id`      | string | Yes      | The unique MongoDB ObjectId of the case. Example: `69f361a39613d2e0a8c60d66` |

#### Response

Returns a single case object with all details: missing person info, case status, priority, reporter details, and timestamps.

---

### 8. Get Pending Cases (Admin)

**`GET`** `/api/cases/?status=pending`

Retrieves all missing persons cases with a `pending` status, intended for admin review.

**Authentication:** Bearer token required (admin only)

#### Request Headers

| Header          | Value                        |
| --------------- | ---------------------------- |
| `Authorization` | `Bearer <your_access_token>` |

#### Query Parameters

| Parameter | Type   | Required | Description                              |
| --------- | ------ | -------- | ---------------------------------------- |
| `status`  | string | Yes      | Set to `pending` to filter pending cases |

#### Response

Returns a list of case objects awaiting admin approval or action.

> **Note:** This endpoint is restricted to admin users. Non-admin requests will be rejected.

---

### 9. Update Case

**`PUT`** `/api/cases/:id`

Updates the details of an existing missing persons case.

**Authentication:** Bearer token required (case owner or admin)

#### Request Headers

| Header          | Value                        |
| --------------- | ---------------------------- |
| `Authorization` | `Bearer <your_access_token>` |
| `Content-Type`  | `application/json`           |

#### Path Parameters

| Parameter | Type   | Required | Description                                                                            |
| --------- | ------ | -------- | -------------------------------------------------------------------------------------- |
| `id`      | string | Yes      | The unique MongoDB ObjectId of the case to update. Example: `69f361a39613d2e0a8c60d66` |

#### Request Body

```json
{
  "status": "active"
}
```

| Field    | Type   | Required | Description                                            |
| -------- | ------ | -------- | ------------------------------------------------------ |
| `status` | string | No       | Updated status of the case (e.g., `active`, `pending`) |

> Any updatable case fields can be included in the request body.

#### Response

Returns the updated case object.

---

### 10. Resolve Case (Admin Only)

**`PATCH`** `/api/cases/:id/resolve`

Marks a missing persons case as resolved. Restricted to admin users only.

**Authentication:** Bearer token required (admin only)

#### Request Headers

| Header          | Value                        |
| --------------- | ---------------------------- |
| `Authorization` | `Bearer <your_access_token>` |
| `Content-Type`  | `application/json`           |

#### Path Parameters

| Parameter | Type   | Required | Description                                                                             |
| --------- | ------ | -------- | --------------------------------------------------------------------------------------- |
| `id`      | string | Yes      | The unique MongoDB ObjectId of the case to resolve. Example: `69f361a39613d2e0a8c60d66` |

#### Request Body

```json
{
  "notes": "family found and reunited"
}
```

| Field   | Type   | Required | Description                                         |
| ------- | ------ | -------- | --------------------------------------------------- |
| `notes` | string | No       | Optional resolution notes or summary of the outcome |

#### Response

Returns the updated case object with `status` set to `resolved`.

> **Note:** Only admin users can resolve cases. Attempting to resolve a case without admin privileges will result in a `403 Forbidden` error.

---

## Error Handling

The Reunite API uses standard HTTP status codes to indicate the outcome of requests.

| Status Code | Meaning                                                            |
| ----------- | ------------------------------------------------------------------ |
| `200`       | OK — Request succeeded                                             |
| `201`       | Created — Resource successfully created                            |
| `400`       | Bad Request — Invalid or missing request parameters                |
| `401`       | Unauthorized — Missing or invalid Bearer token                     |
| `403`       | Forbidden — Authenticated but insufficient permissions             |
| `404`       | Not Found — The requested resource does not exist                  |
| `500`       | Internal Server Error — An unexpected error occurred on the server |

---
