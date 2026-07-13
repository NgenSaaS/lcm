from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.list_params import list_pagination_params, run_list_page
from app.crud import client as client_crud
from app.database import get_db
from app.deps import StaffUser
from app.schemas.client import ClientWrite
from app.services.audit_log import record_audit

router = APIRouter()


@router.get("")
def list_clients(
    _user: StaffUser,
    db: Session = Depends(get_db),
    pagination: tuple[int, int, str | None] = Depends(list_pagination_params),
):
    limit, offset, cursor = pagination
    return run_list_page(
        lambda: client_crud.list_clients_page(db, limit=limit, offset=offset, cursor=cursor)
    )


@router.get("/{client_id}")
def get_client(client_id: str, _user: StaffUser, db: Session = Depends(get_db)):
    row = client_crud.get_client(db, client_id)
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    return row


@router.post("", status_code=status.HTTP_201_CREATED)
def create_client(
    body: ClientWrite,
    user: StaffUser,
    request: Request,
    db: Session = Depends(get_db),
):
    try:
        row, initial_password = client_crud.create_client(db, body)
        if initial_password:
            row["portalInitialPassword"] = initial_password
        record_audit(
            db,
            action="create",
            entity_type="client",
            entity_id=row.get("id"),
            actor=user,
            summary=f"Created client {body.client_name}",
            request=request,
        )
        db.commit()
        return row
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e)) from e
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e


@router.put("/{client_id}")
def update_client(
    client_id: str,
    body: ClientWrite,
    user: StaffUser,
    request: Request,
    db: Session = Depends(get_db),
):
    try:
        out = client_crud.replace_client(db, client_id, body)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(e)) from e
    except IntegrityError as e:
        raise HTTPException(status_code=422, detail=str(e.orig)) from e
    if not out:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    record_audit(
        db,
        action="update",
        entity_type="client",
        entity_id=client_id,
        actor=user,
        summary=f"Updated client {body.client_name}",
        request=request,
    )
    db.commit()
    return out


@router.delete("/{client_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_client(client_id: str, user: StaffUser, request: Request, db: Session = Depends(get_db)):
    if not client_crud.delete_client(db, client_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND)
    record_audit(
        db,
        action="delete",
        entity_type="client",
        entity_id=client_id,
        actor=user,
        summary=f"Deleted client {client_id}",
        request=request,
    )
    db.commit()
    return None
