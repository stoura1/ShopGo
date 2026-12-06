import os
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .assets_gen import ensure_generated_assets
from .database import BASE_DIR, UPLOADS_DIR, init_db
from .routes import auth, catalog, orders, store
from .supabase_client import is_supabase_enabled

WEB_DIR = os.path.join(BASE_DIR, "web")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if not is_supabase_enabled():
        init_db()
        ensure_generated_assets()
    yield


app = FastAPI(
    title="FreshMarket Grocery & Admin API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(store.router)
app.include_router(catalog.router)
app.include_router(orders.router)

for _dir in (
    UPLOADS_DIR,
    os.path.join(WEB_DIR, "css"),
    os.path.join(WEB_DIR, "js"),
    os.path.join(WEB_DIR, "icons"),
):
    try:
        os.makedirs(_dir, exist_ok=True)
    except OSError:
        # Read-only serverless filesystems (e.g. Vercel) do not allow runtime mkdir
        pass

if os.path.isdir(UPLOADS_DIR):
    app.mount("/uploads", StaticFiles(directory=UPLOADS_DIR), name="uploads")
if os.path.isdir(WEB_DIR):
    app.mount("/static", StaticFiles(directory=WEB_DIR), name="static")


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "service": "FreshMarket",
        "backend": "supabase" if is_supabase_enabled() else "sqlite",
    }


@app.get("/")
def serve_storefront():
    return FileResponse(os.path.join(WEB_DIR, "index.html"))


@app.get("/admin")
def serve_admin():
    return FileResponse(os.path.join(WEB_DIR, "admin.html"))


@app.get("/mobile")
def serve_mobile():
    return FileResponse(os.path.join(WEB_DIR, "mobile.html"))


@app.get("/manifest.json")
def serve_manifest():
    return FileResponse(os.path.join(WEB_DIR, "manifest.json"), media_type="application/manifest+json")


@app.get("/sw.js")
def serve_sw():
    return FileResponse(os.path.join(WEB_DIR, "sw.js"), media_type="application/javascript")
