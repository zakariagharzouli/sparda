from flask_login import login_required
from app import db
from app.api import bp


class User(db.Model):
    __tablename__ = 'user'


@bp.route('/users/<int:id>', methods=['DELETE'])
@login_required
def delete_user(id):
    user = db.session.get(User, id)
    db.session.delete(user)
    db.session.commit()
    return {'ok': True}
