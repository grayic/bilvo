# Security

Please don't report security problems in public issues. Open a private security advisory on this repository
("Security" tab → "Report a vulnerability") with the steps to reproduce it, and we'll reply as soon as we can.

## Running it safely

- Bilvo Self-Hosted is made for one person. By default it only listens on your own computer (`127.0.0.1:3000`).
- Before you open it to a network, set `BILVO_PASSWORD` and put HTTPS in front of it (see the README).
- Your AI sign-ins and API keys stay inside the `bilvo-data` Docker volume on your machine.
- The AI tools in the container can run commands inside the container to build your site. Don't mount folders into it
  that you don't want them to see.
