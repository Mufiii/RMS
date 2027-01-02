-- One row per accepted money or stock form submission. The primary key is the
-- database's guarantee that a form sent twice writes once.
CREATE TABLE "request_keys" (
    "id" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "result_id" INTEGER,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "request_keys_pkey" PRIMARY KEY ("id")
);
