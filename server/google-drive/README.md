# Guest IDs and booking PDFs in Google Drive

Every booking gets a folder like `FM001-DEC-001 _Satyam`, made with the booking: its PDF (replaced when the booking changes) and the guests' ID photos. The folder is deleted 30 days after check-out.

1. Drive → open the folder → **Share** → *General access* → **Restricted**. The script saves nothing while the folder is open to anyone with the link.
2. Signed in as the owner of the folder, open <https://script.google.com> → **New project**. Replace everything with `Code.gs` (with your folder ID and a key: `openssl rand -hex 32`).
3. **Services +** → *Drive API* → **Add** (deletes for good; without it deleted folders stay in Drive's bin for 30 more days).
4. Choose `setup` → **Run** → allow the permission. The log must say `OK`.
5. **Deploy → New deployment → Web app**: *Execute as* **Me**, *Who has access* **Anyone** → **Deploy**. Without the key nobody can use it.
6. Put the web app link and the key in `server/.env` as `GOOGLE_DRIVE_SCRIPT_URL` and `GOOGLE_DRIVE_SCRIPT_KEY`, then restart the server. The live server needs both too.
