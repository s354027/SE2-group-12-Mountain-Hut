# SE2-group-12-Mountain-Hut
Mountain Hut Management System – A web application developed by group 12 for the Software Engineering II course at Politecnico di Torino (2026/2027). Designed to support mountain hut operations by coordinating hikers, reservations, staff activities, hiking safety and resource management through a centralized platform.

## User Roles
The application supports different types of users, each with specific responsibilities and access permissions.

- **Visitor:** An unauthenticated user who can browse meal availability, consult menus and register a hiker account.

- **Hiker:** A registered user who visits the mountain hut. Hikers can manage their meal reservations, register planned hikes and confirm their safe arrival.

- **Employee:** A mountain hut staff member responsible for daily operations, including meal scheduling, menu management, reservation management and monitoring active hikes.

- **Warden:** The mountain hut manager, responsible for supervising hut operations and managing staff accounts. Wardens have access to staff functionalities and additional administrative privileges.

## Main Features
### Visitor
- Check meal availability.
- View meal schedules, menus and prices.
- Register a hiker account.

### Hiker
- Make, view, modify and cancel reservations.
- Repeat weekly schedules.
- Create, modify and reuse menus.
- Manage reservations on behalf of hikers.
- Monitor active hikes and expected return time

### Employee
- Manage meal slots and dining tables.
- Repeat weekly schedules.
- Create, modify and reuse menus.
- Manage reservations on behalf of hikers.
- Monitor active hikes and expected return times.

### Warden
- Access staff management functionalities.
- Register staff accounts.

# Run with Docker

The application is distributed as a single Docker image containing the frontend, backend, database setup, and Mailpit development mail server.

No repository clone, Node.js installation, or manual database setup is required.

### Requirements

- Docker Engine or Docker Desktop.
- Available ports 3000 and 8025.

### Pull the image

```bash
docker pull s293687/se2-group-12-mountain-hut:latest
```

### Run the application

```bash
docker run -d --name mountain-hut -p 3000:3000 -p 8025:8025 -v mountain-hut-data:/app/data s293687/se2-group-12-mountain-hut:latest
```

On Windows PowerShell:

```powershell
docker run -d `
  --name mountain-hut `
  -p 3000:3000 `
  -p 8025:8025 `
  -v mountain-hut-data:/app/data `
  s293687/se2-group-12-mountain-hut:latest
```

The application will automatically:
- Generate a persistent session secret.
- Start the Mailpit mail server
- Apply database migrations.
- Initialize the database with demo data on the first run.
- Start the Mountain Hut application.



### Access the application

| Service | URL |
|---|---|
| Mountain Hut | http://localhost:3000 |
| Backend health check | http://localhost:3000/health |
| Mailpit | http://localhost:8025 |

The Docker image is intended for local development and demonstration purposes.

### Demo accounts

| Role | Email | Password |
|---|---|---|
| Hiker | hiker.demo@mountainhut.local | DemoHiker123 |
| Employee | employee.demo@mountainhut.local | DemoEmployee123 |
| Warden | warden.demo@mountainhut.local | DemoWarden123 |

### Stop the application

```bash
docker stop mountain-hut
```

### Restart the application

```bash
docker start mountain-hut
```

Application data is persisted in the `mountain-hut-data` Docker volume.

### Update the application

To download and run the latest version while preserving existing data:

```bash
docker pull s293687/se2-group-12-mountain-hut:latest
docker stop mountain-hut
docker rm mountain-hut
docker run -d --name mountain-hut -p 127.0.0.1:3000:3000 -p 127.0.0.1:8025:8025 -v mountain-hut-data:/app/data s293687/se2-group-12-mountain-hut:latest
```

Reusing the existing Docker volume preserves application data.
Database migrations are automatically applied when the container starts.

### Reset the application

To completely reset the application and recreate the demo database:

```bash
docker rm -f mountain-hut
docker volume rm mountain-hut-data
```

Then run the container again using the command above.
**Warning:** Removing the Docker volume permanently deletes all stored application data.

## Build and Publish the Docker Image

This section is intended for project maintainers.

From the repository root, build the image:

```bash
docker build -t s293687/se2-group-12-mountain-hut:latest .
```

Test the image locally before publishing it.

Authenticate with Docker Hub:

```bash
docker login
```

Publish the image:

```bash
docker push s293687/se2-group-12-mountain-hut:latest
```

Publishing requires write permissions on the Docker Hub repository.

## Troubleshooting

### Container logs

```bash
docker logs mountain-hut
```

### Upgrading from a previous Docker image

Older Docker installations may contain persistent data owned by the root user. Since the application now runs as a non-root user, existing volumes may require a one-time ownership update.

Stop the application container and back up the persistent volume before running:

```bash
docker run --rm --user root --entrypoint sh -v mountain-hut-data:/app/data s293687/se2-group-12-mountain-hut:latest -c "chown -R node:node /app/data && chmod -R u+rwX /app/data"
```

Restart the application afterwards. This operation preserves existing database records, emails and session secrets.

New installations with fresh volumes do not require this procedure.

### Port already allocated

Stop the conflicting container or use a different host port.

### Volume permissions

When upgrading from a root-based Docker image to a non-root image, existing volume files may have incompatible ownership.

Verify the volume permissions before restarting the application.

Do not remove the persistent volume to resolve permission issues unless a complete data reset is intended.

## Project Documentation

- [Backend](backend/README.md)
- [Frontend](frontend/README.md)
- [Database](database/README.md)
- [Testing](tests/README.md)
- [Technical Documentation](docs/README.md)

# MIT-License
The MIT License allows anyone to freely use, modify, distribute, and commercialize the software with minimal restrictions. It requires the original copyright notice and license to be preserved, ensuring recognition of the original authors and their ownership of the source code.