# The canonical Flask application-factory shape (miguelgrinberg/microblog): the app,
# its imports and its blueprint registrations all live inside create_app().
from flask import Flask
from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()


def create_app():
    app = Flask(__name__)
    db.init_app(app)

    from app.auth import bp as auth_bp
    app.register_blueprint(auth_bp, url_prefix='/auth')

    from app.api import bp as api_bp
    app.register_blueprint(api_bp, url_prefix='/api')

    if app.debug:
        # registered only under a condition: not read, so its routes must be DECLARED
        from app.admin import bp as admin_bp
        app.register_blueprint(admin_bp, url_prefix='/admin')

    return app
