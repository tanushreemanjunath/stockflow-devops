"""
Repeatable database initialization and realistic demo data seeder for StockFlow.

Usage:
    python -m scripts.seed           # Creates tables, ensures admin user, seeds if empty
    python -m scripts.seed --reset   # Drops & recreates demo inventory data cleanly
"""
import argparse
import os
import random
from datetime import timedelta
from decimal import Decimal
from dotenv import load_dotenv

load_dotenv()

from app import create_app  # noqa: E402
from app.extensions import db  # noqa: E402
from app.models import Category, Notification, Product, StockTransaction, Supplier, User, utcnow_naive  # noqa: E402
from app.services.auth_service import bootstrap_admin  # noqa: E402


CATEGORIES = [
    ("Networking & Switches", "Managed switches, SFP transceivers, firewalls, and patch panels.", "server", "#8B5CF6"),
    ("Compute & Servers", "Rackmount nodes, edge appliances, and workstation modules.", "cpu", "#22D3EE"),
    ("Storage & Memory", "Enterprise NVMe drives, ECC RAM kits, and NAS enclosures.", "hard-drive", "#10B981"),
    ("Power & Thermal", "Rack PDUs, UPS battery modules, and high-static cooling fans.", "zap", "#F59E0B"),
    ("Industrial Sensors", "Environmental telemetry, RFID readers, and barcode scanners.", "circuit-board", "#EC4899"),
    ("Cables & Accessories", "Structured Cat6A cabling, fiber jumpers, and rack hardware.", "cable", "#6366F1"),
]

SUPPLIERS = [
    ("Apex Industrial Supply", "Maya Chen", "orders@apexindustrial.example", "+1-415-555-0142", "420 Harbor Blvd, Oakland, CA", "Tier-1 networking and rack hardware partner. Net-30 terms."),
    ("Nordic Compute Systems", "Henrik Lindqvist", "fulfillment@nordiccompute.example", "+46-8-555-0194", "Kista Science Tower 8, Stockholm", "Primary compute and edge node distributor."),
    ("Vanguard Microelectronics", "Priya Nair", "supply@vanguardmicro.example", "+1-512-555-0178", "9100 Research Park Dr, Austin, TX", "Enterprise SSDs, memory modules, and telemetry sensors."),
    ("VoltGrid Power Tech", "Marcus Vance", "sales@voltgrid.example", "+1-312-555-0126", "1850 West Loop, Chicago, IL", "Certified rack power distribution and UPS units."),
    ("OptiLink Cabling Corp", "Elena Rostova", "logistics@optilink.example", "+1-206-555-0163", "740 Mercer St, Seattle, WA", "Bulk fiber optic and Cat6A structured cabling."),
    ("Kestrel Robotics & AutoID", "David Okafor", "channel@kestrelautoid.example", "+1-617-555-0188", "225 Binney St, Cambridge, MA", "Industrial barcode scanners and RFID warehouse portals."),
]

PRODUCTS = [
    ("24-Port Managed PoE+ Switch", "NET-SW24-POE", 0, 0, "489.00", 12, 34, 12, "Layer-3 Gigabit managed switch with 370W PoE budget."),
    ("10G SFP+ Optical Transceiver", "NET-SFP10G-SR", 0, 0, "48.50", 30, 82, 12, "850nm multi-mode fiber module up to 300m."),
    ("Enterprise Rack Firewall 1U", "NET-FW1U-PRO", 0, 0, "1290.00", 6, 4, 12, "Dual-WAN threat inspection appliance with HA failover."),
    ("48-Port Core Aggregation Switch", "NET-SW48-CORE", 0, 0, "1850.00", 5, 2, 11, "48x10G SFP+ and 6x100G QSFP28 spine switch."),

    ("Edge Compute Node E400", "CMP-EDGE-E400", 1, 1, "1140.00", 8, 19, 12, "Fanless DIN-rail industrial compute node with dual NIC."),
    ("2U Dual-Socket Rack Server", "CMP-SRV2U-G5", 1, 1, "3450.00", 4, 9, 12, "High-density virtualization host with redundant PSUs."),
    ("GPU Accelerator Card 24GB", "CMP-GPU-24G", 1, 1, "1680.00", 6, 0, 10, "PCIe Gen4 inference accelerator for edge vision workloads."),
    ("BMC Remote Management Module", "CMP-BMC-IPMI", 1, 1, "135.00", 15, 28, 0, "Out-of-band KVM and health telemetry add-in card."),

    ("3.84TB Enterprise NVMe U.2", "STR-NVME-3840", 2, 2, "420.00", 16, 42, 12, "Read-intensive PCIe Gen4 data center SSD."),
    ("64GB DDR5 ECC RDIMM Kit", "STR-DDR5-64G", 2, 2, "265.00", 20, 14, 12, "4800MT/s registered server memory kit."),
    ("8-Bay Rackmount NAS Chassis", "STR-NAS8-2U", 2, 1, "890.00", 5, 11, 11, "Hot-swap 2U storage chassis with 10GbE uplink."),
    ("1.92TB SATA Enterprise SSD", "STR-SATA-1920", 2, 2, "215.00", 20, 6, 12, "Mixed-use 2.5-inch enterprise solid-state drive."),

    ("Smart Metered Rack PDU 24-Out", "PWR-PDU-24M", 3, 3, "340.00", 10, 26, 12, "Vertical 0U metered PDU with remote outlet switching."),
    ("3000VA Online Rack UPS 2U", "PWR-UPS-3KVA", 3, 3, "1120.00", 6, 3, 12, "Double-conversion pure sine wave battery backup."),
    ("UPS Replacement Battery Pack", "PWR-BAT-RBC43", 3, 3, "295.00", 10, 0, 11, "Hot-swappable VRLA sealed lead-acid battery cartridge."),
    ("High-Static 120mm Rack Fan", "PWR-FAN-120HS", 3, 3, "32.00", 25, 68, 12, "Dual ball-bearing PWM cooling module."),

    ("2D Industrial Barcode Scanner", "SNS-SCAN-2D", 4, 5, "225.00", 12, 27, 12, "IP65 rugged cordless warehouse scanner with cradle."),
    ("UHF RFID Dock Portal Reader", "SNS-RFID-UHF", 4, 5, "960.00", 6, 5, 11, "4-port fixed UHF reader for automated pallet intake."),
    ("Temp & Humidity LoRa Sensor", "SNS-ENV-LORA", 4, 2, "78.00", 20, 44, 12, "Long-range cold-chain environmental telemetry probe."),
    ("Smart Bin Weight Load Cell", "SNS-LOAD-50KG", 4, 5, "115.00", 15, 7, 0, "Automated Kanban shelf weight monitoring module."),

    ("Cat6A Shielded Patch 3m (10pk)", "CAB-C6A-3M10", 5, 4, "54.00", 30, 95, 12, "10Gbps S/FTP snagless patch cable bundle."),
    ("OM4 LC-LC Fiber Jumper 5m", "CAB-OM4-5M", 5, 4, "19.50", 40, 112, 12, "Aqua duplex multimode optical patch cord."),
    ("1U Horizontal Cable Manager", "CAB-MGR-1U", 5, 4, "28.00", 20, 18, 12, "Finger-duct steel cable organizer with cover."),
    ("Cage Nuts & M6 Screws (100pk)", "CAB-CAGE-M6", 5, 4, "24.00", 25, 58, 0, "Black oxide rack mounting hardware kit."),
]


def seed_database(reset: bool = False) -> None:
    app = create_app(os.environ.get("FLASK_ENV", "production"))
    with app.app_context():
        db.create_all()

        admin_email = app.config.get("ADMIN_EMAIL", "").strip()
        admin_password = app.config.get("ADMIN_PASSWORD", "").strip()
        admin_name = app.config.get("ADMIN_NAME", "System Administrator").strip()
        admin_user = None
        if admin_email and admin_password:
            admin_user = bootstrap_admin(admin_name, admin_email, admin_password)
            print(f"[seed] Ensured admin account: {admin_user.email}")
        else:
            print("[seed] WARNING: ADMIN_EMAIL or ADMIN_PASSWORD not set; skipping admin bootstrap.")

        staff_email = os.environ.get("DEMO_STAFF_EMAIL", "").strip().lower()
        staff_password = os.environ.get("DEMO_STAFF_PASSWORD", "").strip()
        staff_user = None
        if staff_email and staff_password:
            staff_user = User.query.filter_by(email=staff_email).first()
            if not staff_user:
                staff_user = User(
                    full_name=os.environ.get("DEMO_STAFF_NAME", "Alex Rivera"),
                    email=staff_email,
                    role="staff",
                    is_active=True,
                )
                staff_user.set_password(staff_password)
                db.session.add(staff_user)
                db.session.commit()
                print(f"[seed] Ensured demo staff account: {staff_user.email}")

        if reset:
            Notification.query.delete()
            StockTransaction.query.delete()
            Product.query.delete()
            Category.query.delete()
            Supplier.query.delete()
            db.session.commit()
            print("[seed] Cleared existing inventory data (--reset).")

        if Product.query.count() > 0:
            print("[seed] Demo inventory already exists. Skipping seed (idempotent).")
            return

        rng = random.Random(202604)
        now = utcnow_naive()
        actor_ids = [u.id for u in (admin_user, staff_user) if u is not None]
        default_actor = actor_ids[0] if actor_ids else None

        cat_objs = []
        for name, desc, icon, color in CATEGORIES:
            c = Category(name=name, description=desc, icon=icon, color=color, created_at=now - timedelta(days=380))
            db.session.add(c)
            cat_objs.append(c)

        sup_objs = []
        for name, contact, email, phone, addr, notes in SUPPLIERS:
            s = Supplier(
                name=name,
                contact_name=contact,
                email=email,
                phone=phone,
                address=addr,
                notes=notes,
                created_at=now - timedelta(days=380),
            )
            db.session.add(s)
            sup_objs.append(s)

        db.session.flush()

        po_seq = 1000
        so_seq = 4000

        for item in PRODUCTS:
            name, sku, cat_i, sup_i, price_str, min_thresh, target_qty, months_old, desc = item
            if months_old == 0:
                created_at = now - timedelta(days=rng.randint(4, 18))
            else:
                created_at = now - timedelta(days=months_old * 30 + rng.randint(1, 10))

            product = Product(
                name=name,
                sku=sku,
                category_id=cat_objs[cat_i].id,
                supplier_id=sup_objs[sup_i].id,
                description=desc,
                unit_price=Decimal(price_str),
                quantity=0,
                min_threshold=min_thresh,
                created_at=created_at,
                updated_at=created_at,
            )
            db.session.add(product)
            db.session.flush()

            opening_qty = max(min_thresh * 2, target_qty + rng.randint(6, 20))
            balance = opening_qty

            db.session.add(
                StockTransaction(
                    product_id=product.id,
                    movement_type="in",
                    quantity=opening_qty,
                    balance_after=balance,
                    reference_number=f"OPENING-{sku}",
                    notes="Initial warehouse opening balance",
                    transaction_date=created_at,
                    created_by=default_actor,
                    created_at=created_at,
                )
            )

            span_months = max(1, months_old)
            for m_back in range(span_months - 1, 0, -1):
                base_dt = now - timedelta(days=m_back * 30)
                max_out = max(1, min(balance - 1, max(3, int(min_thresh * 0.9))))
                if balance > 2:
                    out_qty = rng.randint(1, max_out)
                    balance -= out_qty
                    so_seq += 1
                    tx_dt = base_dt + timedelta(days=rng.randint(1, 12), hours=rng.randint(8, 17))
                    if tx_dt < now - timedelta(days=1):
                        db.session.add(
                            StockTransaction(
                                product_id=product.id,
                                movement_type="out",
                                quantity=out_qty,
                                balance_after=balance,
                                reference_number=f"SO-{tx_dt.strftime('%y%m')}-{so_seq}",
                                notes=rng.choice([
                                    "Fulfillment batch dispatch",
                                    "Field installation order",
                                    "Data center rack buildout",
                                    "Regional warehouse transfer",
                                ]),
                                transaction_date=tx_dt,
                                created_by=rng.choice(actor_ids) if actor_ids else None,
                                created_at=tx_dt,
                            )
                        )

                if balance < max(min_thresh * 2, target_qty + 5) or rng.random() < 0.55:
                    in_qty = rng.randint(max(3, min_thresh // 2), max(6, int(min_thresh * 1.4)))
                    balance += in_qty
                    po_seq += 1
                    tx_dt = base_dt + timedelta(days=rng.randint(13, 25), hours=rng.randint(8, 16))
                    if tx_dt < now - timedelta(days=1):
                        db.session.add(
                            StockTransaction(
                                product_id=product.id,
                                movement_type="in",
                                quantity=in_qty,
                                balance_after=balance,
                                reference_number=f"PO-{tx_dt.strftime('%y%m')}-{po_seq}",
                                notes=f"Supplier replenishment from {sup_objs[sup_i].name}",
                                transaction_date=tx_dt,
                                created_by=rng.choice(actor_ids) if actor_ids else None,
                                created_at=tx_dt,
                            )
                        )

            diff = target_qty - balance
            if diff != 0:
                tx_dt = now - timedelta(days=rng.randint(1, 9), hours=rng.randint(1, 10))
                if diff > 0:
                    po_seq += 1
                    balance += diff
                    ref = f"PO-{tx_dt.strftime('%y%m')}-{po_seq}"
                    mtype = "in"
                    note = "Scheduled quarterly restock receipt"
                else:
                    so_seq += 1
                    balance -= abs(diff)
                    ref = f"SO-{tx_dt.strftime('%y%m')}-{so_seq}"
                    mtype = "out"
                    note = "High-priority client fulfillment dispatch"

                db.session.add(
                    StockTransaction(
                        product_id=product.id,
                        movement_type=mtype,
                        quantity=abs(diff),
                        balance_after=balance,
                        reference_number=ref,
                        notes=note,
                        transaction_date=tx_dt,
                        created_by=rng.choice(actor_ids) if actor_ids else None,
                        created_at=tx_dt,
                    )
                )

            product.quantity = balance
            product.updated_at = now - timedelta(days=rng.randint(0, 5))

        db.session.flush()

        for p in Product.query.all():
            if p.status == "out_of_stock":
                db.session.add(
                    Notification(
                        notification_type="out_of_stock",
                        severity="danger",
                        title=f"Out of Stock: {p.name}",
                        message=f"{p.name} ({p.sku}) is depleted (0 units). Minimum threshold is {p.min_threshold}.",
                        product_id=p.id,
                        is_read=False,
                        created_at=now - timedelta(hours=rng.randint(2, 24)),
                    )
                )
            elif p.status == "critical":
                db.session.add(
                    Notification(
                        notification_type="critical",
                        severity="danger",
                        title=f"Critical Stock: {p.name}",
                        message=f"{p.name} ({p.sku}) is critically low at {p.quantity} unit(s) (threshold: {p.min_threshold}).",
                        product_id=p.id,
                        is_read=False,
                        created_at=now - timedelta(hours=rng.randint(4, 48)),
                    )
                )
            elif p.status == "low":
                db.session.add(
                    Notification(
                        notification_type="low",
                        severity="warning",
                        title=f"Low Stock Warning: {p.name}",
                        message=f"{p.name} ({p.sku}) is at {p.quantity} unit(s), below threshold {p.min_threshold}.",
                        product_id=p.id,
                        is_read=False,
                        created_at=now - timedelta(hours=rng.randint(6, 72)),
                    )
                )

        recent_txs = StockTransaction.query.order_by(StockTransaction.transaction_date.desc()).limit(6).all()
        for idx, tx in enumerate(recent_txs):
            label = "Stock In" if tx.movement_type == "in" else "Stock Out"
            db.session.add(
                Notification(
                    notification_type="movement",
                    severity="info",
                    title=f"{label}: {tx.product.name}",
                    message=f"{tx.quantity} unit(s) recorded under {tx.reference_number}. Balance: {tx.balance_after}.",
                    product_id=tx.product_id,
                    transaction_id=tx.id,
                    is_read=(idx >= 2),
                    created_at=tx.transaction_date,
                )
            )

        db.session.commit()
        print(
            f"[seed] Seeded {Category.query.count()} categories, {Supplier.query.count()} suppliers, "
            f"{Product.query.count()} products, {StockTransaction.query.count()} transactions, "
            f"and {Notification.query.count()} notifications."
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed StockFlow database with realistic warehouse data.")
    parser.add_argument("--reset", action="store_true", help="Clear existing inventory tables before seeding.")
    args = parser.parse_args()
    seed_database(reset=args.reset)
