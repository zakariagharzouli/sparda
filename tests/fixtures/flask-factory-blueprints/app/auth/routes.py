from app.auth import bp


@bp.route('/login', methods=['POST'])
def login():
    return {'ok': True}
