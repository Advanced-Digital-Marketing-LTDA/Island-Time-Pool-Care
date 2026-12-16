# syntax=docker/dockerfile:1
# Frappe CRM for Island Time Pool Care: Frappe's own Frappe CRM image with this repository's itpc_crm app added.
# The base image is built by Frappe CRM's release workflow with frappe_docker's layered Containerfile
# (Frappe Framework 16.65.0, Frappe CRM 16.9.0) and pinned by digest, so a rebuild gives the same CRM.
# To upgrade Frappe CRM, change the tag and digest to a newer release, then redeploy: the migrate service
# runs the database migrations.
FROM ghcr.io/frappe/crm:v16.9.0@sha256:6075fea5d8532b37c6a99a1a4fbaf976a85e687056976d1a95f09e0f52f235bc
USER frappe

WORKDIR /home/frappe/frappe-bench
COPY --chown=frappe:0 apps/itpc_crm apps/itpc_crm
# Install the app into the bench, list it after crm (its /crm page must win over Frappe CRM's), and link its
# static files where the image keeps the other apps' assets.
RUN env/bin/pip install --no-cache-dir --no-deps -e apps/itpc_crm \
    && printf 'frappe\ncrm\nitpc_crm\n' > sites/apps.txt \
    && ln -s /home/frappe/frappe-bench/apps/itpc_crm/itpc_crm/public assets/itpc_crm \
    && chmod -R g=u apps/itpc_crm
