from app import db
from app.admin import bp


@bp.route('/purge', methods=['POST'])
def purge():
    db.session.execute(db.text('DELETE FROM post'))
    db.session.commit()
    return {'ok': True}
