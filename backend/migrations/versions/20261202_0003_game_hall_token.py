"""games.hall_token: the projector screen access token (design sprint D7)

The hall screen is read by anyone in the room, so it must NOT ride the
sequential game id (enumerate = read every game) and must not leak the
join codes' payload. A separate random token, shown to the host only,
opens the read-only aggregates endpoint.

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-02 18:10:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("games", schema=None) as batch_op:
        # 2.6M base32-ish values of a 12-char body: unguessable, indexed.
        batch_op.add_column(sa.Column("hall_token", sa.String(32), nullable=True))
        batch_op.create_index("ix_games_hall_token", ["hall_token"], unique=True)


def downgrade() -> None:
    with op.batch_alter_table("games", schema=None) as batch_op:
        batch_op.drop_index("ix_games_hall_token")
        batch_op.drop_column("hall_token")
