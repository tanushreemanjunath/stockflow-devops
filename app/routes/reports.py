from flask import Blueprint, Response, jsonify, request
from app.routes.security import login_required
from app.services import analytics_service

reports_bp = Blueprint("reports", __name__, url_prefix="/api/reports")


@reports_bp.get("")
@login_required
def get_reports():
    return jsonify(
        analytics_service.get_reports_data(
            start_date=request.args.get("start_date"),
            end_date=request.args.get("end_date"),
        )
    ), 200


@reports_bp.get("/export")
@login_required
def export_csv():
    filename, csv_content = analytics_service.export_report_csv(
        report_type=request.args.get("type", "inventory"),
        start_date=request.args.get("start_date"),
        end_date=request.args.get("end_date"),
    )
    return Response(
        csv_content,
        status=200,
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
