// Objection Docs:
// http://vincit.github.io/objection.js/

import { Model } from "objection";
import db from "../db.js";

Model.knex(db());

class Smtp extends Model {
	static tableName = "npmplus_smtp";
}

export default Smtp;
